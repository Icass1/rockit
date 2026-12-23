import re
from collections.abc import Awaitable, Callable, Sequence

from cachetools import TTLCache
from spotify_scraper import AsyncSpotifyClient
from spotify_scraper.batch import BatchItem
from spotify_scraper.errors import RateLimitedError
from spotify_scraper.http import AsyncHttpxTransport, RateLimit, RetryPolicy
from spotify_scraper.models.album import Album as ScraperAlbum
from spotify_scraper.models.artist import Artist as ScraperArtist
from spotify_scraper.models.common import (
    AlbumRef as ScraperAlbumRef,
)
from spotify_scraper.models.common import (
    ArtistRef as ScraperArtistRef,
)
from spotify_scraper.models.common import (
    Image as ScraperImage,
)
from spotify_scraper.models.playlist import (
    Playlist as ScraperPlaylist,
)
from spotify_scraper.models.playlist import (
    PlaylistTrack as ScraperPlaylistTrack,
)
from spotify_scraper.models.search import SearchResults as ScraperSearchResults
from spotify_scraper.models.track import Track as ScraperTrack
from sqlalchemy.ext.asyncio import AsyncSession

from core.framework.externalRecommendation.rateLimiter import RateLimiter
from core.utils.timeIt import time_it
from logger import getLogger
from result import Result, ResultCode
from spotifyScrapper.framework.models.spotifyScrapperApi import (
    ScrappedAlbum,
    ScrappedArtist,
    ScrappedImage,
    ScrappedPlaylist,
    ScrappedPlaylistItem,
    ScrappedSearchResults,
    ScrappedTrack,
)
from spotifyScrapper.framework.spotifyScrapperTransport import SpotifyScrapperTransport
from spotifyScrapper.responses.spotifyPreviewResponse import SpotifyPreviewResponse

logger = getLogger(__name__)

SPOTIFY_MAX_OPERATIONS = 4
SPOTIFY_BATCH_CONCURRENCY = 3
SPOTIFY_REQUESTS_PER_SECOND = 2.0


# ── Conversion helpers (SpotifyScraper models → Scrapped* types) ─────────


def _to_scrapped_image(img: ScraperImage) -> ScrappedImage:
    return ScrappedImage(url=img.url, width=img.width, height=img.height)


def _artist_ref_to_scrapped(ref: ScraperArtistRef) -> ScrappedArtist:
    return ScrappedArtist(id=ref.id, name=ref.name)


def _album_ref_to_scrapped(ref: ScraperAlbumRef) -> ScrappedAlbum:
    return ScrappedAlbum(
        id=ref.id,
        name=ref.name,
        images=[_to_scrapped_image(img) for img in ref.images],
    )


def _track_to_scrapped(t: ScraperTrack) -> ScrappedTrack:
    album = None
    if t.album:
        album = _album_ref_to_scrapped(t.album)
    return ScrappedTrack(
        id=t.id,
        name=t.name,
        artists=[_artist_ref_to_scrapped(a) for a in t.artists],
        album=album,
        duration_ms=t.duration_ms,
        track_number=t.track_number or 0,
        disc_number=1,
        preview_url=t.preview_url,
    )


def _album_to_scrapped(a: ScraperAlbum) -> ScrappedAlbum:
    return ScrappedAlbum(
        id=a.id,
        name=a.name,
        artists=[_artist_ref_to_scrapped(ar) for ar in a.artists],
        images=[_to_scrapped_image(img) for img in a.images],
        release_date=a.release_date.strftime("%Y-%m-%d") if a.release_date else "",
        total_tracks=a.total_tracks or 0,
        copyrights=[{"type": "", "text": c} for c in a.copyrights],
        tracks=[_track_to_scrapped(t) for t in a.tracks],
    )


def _artist_to_scrapped(artist: ScraperArtist) -> ScrappedArtist:
    return ScrappedArtist(
        id=artist.id,
        name=artist.name,
        images=[_to_scrapped_image(img) for img in artist.images],
        followers=artist.followers or 0,
    )


def _playlist_track_to_scrapped(pt: ScraperPlaylistTrack) -> ScrappedPlaylistItem:
    return ScrappedPlaylistItem(
        track=_track_to_scrapped(pt.track) if pt.track else None,
        added_at=pt.added_at.isoformat() if pt.added_at else "",
        added_by=pt.added_by.name if pt.added_by else "",
    )


def _playlist_to_scrapped(p: ScraperPlaylist) -> ScrappedPlaylist:
    return ScrappedPlaylist(
        id=p.id,
        name=p.name,
        description=p.description or "",
        images=[_to_scrapped_image(img) for img in p.images],
        owner=p.owner.name if p.owner else "",
        total_tracks=p.total_tracks,
        tracks=[_playlist_track_to_scrapped(t) for t in p.tracks],
    )


def _search_results_to_scrapped(sr: ScraperSearchResults) -> ScrappedSearchResults:
    results = ScrappedSearchResults()
    results.tracks = [_track_to_scrapped(t) for t in sr.tracks]
    results.albums = [_album_ref_to_scrapped(a) for a in sr.albums]
    results.artists = [_artist_to_scrapped(a) for a in sr.artists]
    results.playlists = [_playlist_to_scrapped(p) for p in sr.playlists]
    return results


# ── The scraper API client ──────────────────────────────────────────────────


class SpotifyScrapperApi:
    def __init__(self) -> None:
        self._previews = TTLCache[str, SpotifyPreviewResponse](maxsize=2048, ttl=900)
        self._active_operations = 0
        self._transport: SpotifyScrapperTransport | None = None
        self._client: AsyncSpotifyClient | None = None

    def _get_client(self) -> AsyncSpotifyClient:
        if self._client is None:
            self._transport = SpotifyScrapperTransport(
                transport=AsyncHttpxTransport(
                    timeout=15.0,
                    rate_limit=RateLimit(per_second=SPOTIFY_REQUESTS_PER_SECOND, burst=2),
                    retry=RetryPolicy(max_attempts=1),
                ),
                limiter=RateLimiter(
                    min_interval_seconds=1 / SPOTIFY_REQUESTS_PER_SECOND,
                    max_wait_seconds=3.0,
                ),
            )
            self._client = AsyncSpotifyClient(
                transport=self._transport,
                max_concurrency=SPOTIFY_BATCH_CONCURRENCY,
            )
        return self._client

    async def aclose(self) -> None:
        if self._client is not None:
            await self._client.aclose()
            self._client = None
        if self._transport is not None:
            await self._transport.aclose()
            self._transport = None

    async def _run_async[T](
        self,
        operation: str,
        fetch: Callable[[AsyncSpotifyClient], Awaitable[T]],
        *,
        background: bool = False,
    ) -> Result[T]:
        if background and self._active_operations:
            return Result(code=ResultCode.RATE_LIMITED, message="Spotify scraper busy")
        if self._active_operations >= SPOTIFY_MAX_OPERATIONS:
            logger.warning("Spotify scraper busy. Skipping %s", operation)
            return Result(code=ResultCode.RATE_LIMITED, message="Spotify scraper busy")
        if self._transport is not None and self._transport.cooldown_active():
            logger.debug("Spotify scraper cooldown. Skipping %s", operation)
            return Result(code=ResultCode.RATE_LIMITED, message="Spotify scraper cooldown active")

        self._active_operations += 1
        try:
            result = await fetch(self._get_client())
            return Result(code=ResultCode.OK, message="OK", result=result)
        except Exception as error:
            # The SDK wraps transport errors during anonymous token bootstrap.
            if isinstance(error, RateLimitedError) or isinstance(error.__cause__, RateLimitedError):
                logger.warning("Spotify scraper rate limited %s", operation)
                return Result(
                    code=ResultCode.RATE_LIMITED, message="Spotify scraper rate limit active"
                )
            logger.warning("Spotify scraper %s failed: %s", operation, type(error).__name__)
            return Result(
                code=ResultCode.GENERAL_ERROR, message=f"Spotify scraper {operation} failed"
            )
        finally:
            self._active_operations -= 1

    @staticmethod
    def _convert_batch[T, U](items: Sequence[BatchItem[T]], convert: Callable[[T], U]) -> list[U]:
        converted: list[U] = []
        rate_limited: RateLimitedError | None = None
        for item in items:
            if isinstance(item.error, RateLimitedError):
                rate_limited = item.error
            if item.result is None:
                continue
            try:
                converted.append(convert(item.result))
            except Exception as error:
                logger.warning("Could not convert Spotify scraper item: %s", type(error).__name__)
        if not converted and rate_limited is not None:
            raise rate_limited
        return converted

    @time_it
    async def get_albums_async(
        self, session: AsyncSession, ids: list[str]
    ) -> Result[list[ScrappedAlbum]]:
        if not ids:
            return Result(code=ResultCode.OK, message="OK", result=[])

        async def fetch(client: AsyncSpotifyClient) -> list[ScrappedAlbum]:
            items = await client.get_albums(list(dict.fromkeys(ids)))
            return self._convert_batch(items=items, convert=_album_to_scrapped)

        return await self._run_async(operation="albums", fetch=fetch)

    @time_it
    async def get_tracks_async(
        self, session: AsyncSession, ids: list[str]
    ) -> Result[list[ScrappedTrack]]:
        if not ids:
            return Result(code=ResultCode.OK, message="OK", result=[])

        async def fetch(client: AsyncSpotifyClient) -> list[ScrappedTrack]:
            items = await client.get_tracks(list(dict.fromkeys(ids)))
            return self._convert_batch(items=items, convert=_track_to_scrapped)

        return await self._run_async(operation="tracks", fetch=fetch)

    @time_it
    async def get_artists_async(
        self, session: AsyncSession, ids: list[str]
    ) -> Result[list[ScrappedArtist]]:
        if not ids:
            return Result(code=ResultCode.OK, message="OK", result=[])

        async def fetch(client: AsyncSpotifyClient) -> list[ScrappedArtist]:
            items = await client.get_artists(list(dict.fromkeys(ids)))
            return self._convert_batch(items=items, convert=_artist_to_scrapped)

        return await self._run_async(operation="artists", fetch=fetch)

    async def get_playlist_async(self, session: AsyncSession, id: str) -> Result[ScrappedPlaylist]:
        async def fetch(client: AsyncSpotifyClient) -> ScrappedPlaylist:
            playlist = await client.get_playlist(id, max_tracks=None)
            return _playlist_to_scrapped(playlist)

        return await self._run_async(operation="playlist", fetch=fetch)

    async def get_chart_playlist_async(
        self, playlist_id: str, limit: int
    ) -> Result[ScrappedPlaylist]:
        async def fetch(client: AsyncSpotifyClient) -> ScrappedPlaylist:
            playlist = await client.get_playlist(playlist_id, max_tracks=limit)
            return _playlist_to_scrapped(playlist)

        return await self._run_async(operation="public chart", fetch=fetch, background=True)

    def _remember_preview(self, spotify_id: str, url: str | None) -> SpotifyPreviewResponse:
        if not url or not re.fullmatch(
            r"https://(?:p|audio-preview)\.scdn\.co/mp3-preview/[A-Za-z0-9]+(?:\?[^\s]*)?", url
        ):
            url = None
        preview = SpotifyPreviewResponse(previewUrl=url)
        self._previews[spotify_id] = preview
        return preview

    async def preview_async(self, spotify_id: str) -> Result[SpotifyPreviewResponse]:
        cached = self._previews.get(spotify_id)
        if cached is not None:
            return Result(code=ResultCode.OK, message="OK", result=cached)

        async def fetch(client: AsyncSpotifyClient) -> SpotifyPreviewResponse:
            track = await client.get_track(spotify_id)
            return self._remember_preview(spotify_id, track.preview_url)

        return await self._run_async(operation="preview", fetch=fetch, background=True)

    async def search_async(self, query: str, limit: int = 10) -> Result[ScrappedSearchResults]:
        async def fetch(client: AsyncSpotifyClient) -> ScrappedSearchResults:
            results = await client.search(query, limit=limit)
            for track in results.tracks:
                if track.preview_url:
                    self._remember_preview(track.id, track.preview_url)
            return _search_results_to_scrapped(results)

        return await self._run_async(operation="search", fetch=fetch)


spotify_scrapper_api = SpotifyScrapperApi()
