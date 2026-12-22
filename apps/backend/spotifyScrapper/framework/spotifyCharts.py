import asyncio
import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

from pydantic import TypeAdapter, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db import db_context
from core.framework import providers
from core.framework.media.media import Media
from core.responses.searchResponse import ArtistSearchResultsItem, BaseSearchResultsItem
from logger import getLogger
from result import Result, ResultCode
from spotifyScrapper.access.spotifyChartAccess import SpotifyChartAccess
from spotifyScrapper.access.spotifyScrapperAccess import SpotifyScrapperAccess
from spotifyScrapper.framework.models.spotifyScrapperApi import ScrappedPlaylist
from spotifyScrapper.framework.spotifyScrapperApi import spotify_scrapper_api
from spotifyScrapper.responses.spotifyChartsResponse import (
    SpotifyChartKey,
    SpotifyChartResponse,
    SpotifyChartsResponse,
    SpotifyChartSummary,
)

logger = getLogger(__name__)

CHART_TRACK_LIMIT = 50
REFRESH_RETRY = timedelta(hours=1)
REFRESH_INTERVAL_SECONDS = 15 * 60
REFRESH_TIMEOUT_SECONDS = 20
TRACK_ID = re.compile(r"[A-Za-z0-9]{22}")
_track_adapter = TypeAdapter(list[BaseSearchResultsItem])


@dataclass(frozen=True)
class SpotifyChart:
    key: SpotifyChartKey
    playlist_id: str
    ranked: bool

    @property
    def source_url(self) -> str:
        return f"https://open.spotify.com/playlist/{self.playlist_id}"

    def next_refresh(self, now: datetime) -> datetime:
        if self.ranked:
            return now + timedelta(days=1)
        friday = (now + timedelta(days=(4 - now.weekday()) % 7)).replace(
            hour=10, minute=0, second=0, microsecond=0
        )
        return friday if friday > now else friday + timedelta(days=7)


CHARTS = (
    SpotifyChart("spain", "37i9dQZEVXbNFJfN1Vw8d9", ranked=True),
    SpotifyChart("global", "37i9dQZEVXbMDoHDwVN2tF", ranked=True),
    SpotifyChart("new-music-spain", "37i9dQZF1DX6PYajiT4pAf", ranked=False),
)


class SpotifyCharts:
    @staticmethod
    def enabled() -> bool:
        from spotifyScrapper.framework.provider.spotifyScrapperProvider import (
            SpotifyScrapperProvider,
        )

        return any(isinstance(p, SpotifyScrapperProvider) for p in providers.get_media_providers())

    @staticmethod
    async def list_async(session: AsyncSession) -> Result[SpotifyChartsResponse]:
        if not SpotifyCharts.enabled():
            return Result(code=ResultCode.OK, message="OK", result=SpotifyChartsResponse(charts=[]))
        covers = await SpotifyChartAccess.get_covers_async(session=session)
        if covers.is_not_ok():
            logger.warning("Could not read Spotify chart covers. %s", covers.info())
            return Result(code=covers.code(), message=covers.message())
        return Result(
            code=ResultCode.OK,
            message="OK",
            result=SpotifyChartsResponse(
                charts=[
                    SpotifyChartSummary(
                        key=chart.key,
                        imageUrl=covers.result().get(chart.playlist_id, ""),
                        sourceUrl=chart.source_url,
                    )
                    for chart in CHARTS
                ]
            ),
        )

    @staticmethod
    async def get_async(
        session: AsyncSession, key: SpotifyChartKey
    ) -> Result[SpotifyChartResponse]:
        chart = next(chart for chart in CHARTS if chart.key == key)
        if not SpotifyCharts.enabled():
            logger.warning("Spotify chart requested while the provider is disabled")
            return Result(code=ResultCode.NOT_FOUND, message="Chart unavailable")
        cached = await SpotifyChartAccess.get_tracks_async(
            session=session, playlist_id=chart.playlist_id
        )
        if cached.is_not_ok():
            logger.warning("Could not read Spotify chart. %s", cached.info())
            return Result(code=cached.code(), message=cached.message())

        try:
            tracks = _track_adapter.validate_python(cached.result())
        except ValidationError:
            logger.warning("Invalid Spotify chart snapshot for %s", key)
            tracks = []

        ids = [track.providerUrl.rsplit("/", 1)[-1] for track in tracks]
        available = await SpotifyScrapperAccess.get_downloaded_search_ids_async(
            session=session, spotify_ids=ids
        )
        local_ids = available.result() if available.is_ok() else {}
        if available.is_not_ok():
            logger.warning("Could not match local songs for Spotify chart. %s", available.info())
        songs = {
            song.publicId: song
            for song in await Media.resolve_songs_from_public_ids_async(
                session=session, public_ids=list(dict.fromkeys(local_ids.values()))
            )
            if song.downloaded
        }
        for track, spotify_id in zip(tracks, ids, strict=True):
            public_id = local_ids.get(spotify_id)
            if public_id in songs:
                track.publicId = public_id
                track.downloaded = True
        return Result(
            code=ResultCode.OK,
            message="OK",
            result=SpotifyChartResponse(tracks=tracks, songs=list(songs.values())),
        )

    @staticmethod
    def build_snapshot(
        chart: SpotifyChart, playlist: ScrappedPlaylist
    ) -> list[BaseSearchResultsItem]:
        """Only accept complete positions. An embed fallback can omit later pages."""
        expected = CHART_TRACK_LIMIT
        if not chart.ranked and playlist.total_tracks is not None:
            expected = min(expected, playlist.total_tracks)
        if playlist.id != chart.playlist_id or expected < 1 or len(playlist.tracks) < expected:
            return []

        tracks: list[BaseSearchResultsItem] = []
        seen: set[str] = set()
        for item in playlist.tracks[:expected]:
            track = item.track
            if (
                track is None
                or not TRACK_ID.fullmatch(track.id)
                or not track.name.strip()
                or not track.artists
                or track.id in seen
            ):
                return []
            seen.add(track.id)
            tracks.append(
                BaseSearchResultsItem(
                    type="song",
                    name=track.name,
                    provider="Spotify",
                    providerUrl=f"https://open.spotify.com/track/{track.id}",
                    imageUrl=track.album.images[0].url
                    if track.album and track.album.images
                    else "",
                    artists=[
                        ArtistSearchResultsItem(name=artist.name, url="")
                        for artist in track.artists
                    ],
                    downloaded=False,
                    url=None,
                )
            )
        return tracks

    @staticmethod
    async def refresh_async(chart: SpotifyChart) -> None:
        now = datetime.now(UTC)
        retry_at = now + REFRESH_RETRY
        async with db_context.session_scope_async() as session:
            claimed = await SpotifyChartAccess.claim_async(
                session=session, playlist_id=chart.playlist_id, now=now, retry_at=retry_at
            )
            if claimed.is_not_ok():
                logger.warning("Could not claim Spotify chart refresh. %s", claimed.info())
                return
            if not claimed.result():
                return

        try:
            async with asyncio.timeout(REFRESH_TIMEOUT_SECONDS):
                result = await spotify_scrapper_api.get_chart_playlist_async(
                    playlist_id=chart.playlist_id, limit=CHART_TRACK_LIMIT
                )
        except TimeoutError:
            logger.warning("Spotify chart refresh timed out: %s", chart.key)
            return
        if result.is_not_ok():
            logger.warning("Could not refresh Spotify chart %s. %s", chart.key, result.info())
            return

        playlist = result.result()
        tracks = SpotifyCharts.build_snapshot(chart=chart, playlist=playlist)
        if not tracks:
            logger.warning("Keeping previous snapshot for incomplete Spotify chart %s", chart.key)
            return

        async with db_context.session_scope_async() as session:
            saved = await SpotifyChartAccess.save_async(
                session=session,
                playlist_id=chart.playlist_id,
                claimed_until=retry_at,
                next_refresh_at=chart.next_refresh(now=datetime.now(UTC)),
                cover=playlist.images[0].url if playlist.images else "",
                tracks=[track.model_dump(mode="json") for track in tracks],
            )
            if saved.is_not_ok() or not saved.result():
                logger.warning("Could not save Spotify chart %s. %s", chart.key, saved.info())

    @staticmethod
    async def run_async() -> None:
        await asyncio.sleep(10)
        while True:
            if SpotifyCharts.enabled():
                for chart in CHARTS:
                    try:
                        await SpotifyCharts.refresh_async(chart=chart)
                    except Exception:
                        logger.exception("Spotify chart refresh failed for %s", chart.key)
            await asyncio.sleep(REFRESH_INTERVAL_SECONDS)
