import asyncio
from collections import Counter
from typing import TYPE_CHECKING

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.image import ImageRow
from core.framework.downloader.baseDownload import BaseDownload
from core.framework.media.image import Image
from core.framework.objectFiles import ObjectFiles
from core.framework.provider.baseMediaProvider import BaseMediaProvider
from core.framework.storage import Storage
from core.responses.baseAlbumWithoutSongsResponse import (
    BaseAlbumWithoutSongsResponse,
)
from core.responses.baseAlbumWithSongsResponse import BaseAlbumWithSongsResponse
from core.responses.baseArtistResponse import BaseArtistResponse
from core.responses.basePlaylistWithMediasResponse import (
    BasePlaylistWithMediasResponse,
    PlaylistResponseItem,
)
from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from core.responses.searchResponse import (
    ArtistSearchResultsItem,
    BaseSearchResultsItem,
)
from core.utils.timeIt import time_it
from logger import getLogger
from result import Result, ResultCode
from youtubeMusic.access.youtubeMusicAccess import YoutubeMusicAccess
from youtubeMusic.framework.download.imageDownload import ImageDownload
from youtubeMusic.framework.download.youtubeMusicDownload import (
    YoutubeMusicDownload,
)
from youtubeMusic.framework.models.albumMergeSummary import AlbumMergeSummary
from youtubeMusic.framework.models.trackPlacement import TrackPlacement
from youtubeMusic.responses.albumResponse import YoutubeMusicAlbumResponse
from youtubeMusic.responses.artistResponse import YoutubeMusicArtistResponse
from youtubeMusic.responses.songResponse import YoutubeMusicTrackResponse
from youtubeMusic.utils.youtubeMusicApi import (
    YoutubeMusicAlbum,
    YoutubeMusicApi,
    YoutubeMusicArtist,
    YoutubeMusicPlaylist,
    YoutubeMusicPlaylistTrack,
    YoutubeMusicTrack,
)

if TYPE_CHECKING:
    from youtubeMusic.access.db.ormModels.album import AlbumRow
    from youtubeMusic.access.db.ormModels.artist import ArtistRow
    from youtubeMusic.access.db.ormModels.playlist import PlaylistRow
    from youtubeMusic.access.db.ormModels.track import TrackRow

logger = getLogger(__name__)


class YoutubeMusic:
    provider: BaseMediaProvider
    provider_name: str

    @staticmethod
    async def get_audio_url_async(session: AsyncSession, public_id: str) -> Result[str]:
        """Resolve a legacy audio reference using the same S3 URL as song responses."""
        found = await YoutubeMusicAccess.get_track_by_public_id_async(
            session=session, public_id=public_id
        )
        if found.is_not_ok():
            logger.error(f"Cannot resolve stored track audio: {found.info()}")
            return Result(code=found.code(), message=found.message())
        track = found.result()
        if track.storage_object is None:
            logger.warning("Requested audio has no downloaded object: %s", public_id)
            return Result(code=ResultCode.NOT_FOUND, message="Track audio not downloaded")
        url = Storage.get_public_url(track.storage_object)
        if not url:
            logger.error("Cannot create stored track audio URL: %s", public_id)
            return Result(code=ResultCode.GENERAL_ERROR, message="Track audio unavailable")
        return Result(code=ResultCode.OK, message="OK", result=url)

    @staticmethod
    async def get_provider_id() -> Result[int]:
        a_result: Result[int] = YoutubeMusic.provider.get_id()
        if a_result.is_not_ok():
            logger.error(f"Error getting provider id. {a_result.info()}")
            return Result(code=a_result.code(), message=a_result.message())
        return a_result

    @staticmethod
    async def get_or_create_image_async(
        session: AsyncSession,
        url: str,
    ) -> Result[ImageRow]:
        return await ImageDownload.download_and_create_internal_image_async(
            session=session, url=url
        )

    @staticmethod
    async def download_images_batch_async(
        session: AsyncSession,
        urls: set[str],
    ) -> dict[str, tuple[str, str]]:
        """Download multiple images in parallel.

        Returns a mapping from each URL to (internal_url, dominant_color).
        Falls back to the external URL on failure.
        """

        import asyncio

        downloads = await asyncio.gather(
            *[
                ImageDownload.download_and_create_internal_image_async(session=session, url=url)
                for url in urls
            ]
        )

        result: dict[str, tuple[str, str]] = {}
        for url, a_result in zip(urls, downloads):
            if a_result.is_ok():
                image_row = a_result.result()
                a_result_image_url: Result[str] = await Image.get_internal_image_url_async(
                    image=image_row
                )
                if a_result_image_url.is_ok():
                    result[url] = (
                        a_result_image_url.result(),
                        image_row.dominant_color,
                    )
                else:
                    logger.warning(
                        f"Failed to get internal image URL from {url}: {a_result_image_url.info()}"
                    )
                    result[url] = (url, image_row.dominant_color)
            else:
                logger.warning(f"Failed to download image from {url}: {a_result.info()}")
                result[url] = (url, "")
        return result

    @staticmethod
    async def get_or_create_artist_async(
        session: AsyncSession,
        raw: "YoutubeMusicArtist",
        provider_id: int,
    ) -> Result["ArtistRow"]:
        a_result_img = await ImageDownload.download_and_create_internal_image_async(
            session=session, url=raw.thumbnail_url
        )
        image_id: int
        if a_result_img.is_ok():
            image_id = a_result_img.result().id
        else:
            a_result_image = await Image.get_image_from_key_async(
                session=session, key="artist-placeholder.png"
            )
            if a_result_image.is_ok():
                image_id = a_result_image.result().id
            else:
                logger.error(f"Error getting placeholder image: {a_result_image.info()}")
                return Result(code=a_result_image.code(), message=a_result_image.message())

        return await YoutubeMusicAccess.get_or_create_artist_with_image_id_async(
            session=session,
            raw=raw,
            provider_id=provider_id,
            image_id=image_id,
        )

    @staticmethod
    async def get_or_create_album_async(
        session: AsyncSession,
        raw: "YoutubeMusicAlbum",
        artist_map: dict[str, "ArtistRow"],
        provider_id: int,
    ) -> Result["AlbumRow"]:
        a_result_img = await ImageDownload.download_and_create_internal_image_async(
            session=session, url=raw.thumbnail_url
        )
        if a_result_img.is_not_ok():
            logger.error(f"Error creating image: {a_result_img.info()}")
            return Result(code=a_result_img.code(), message=a_result_img.message())
        image_id = a_result_img.result().id

        return await YoutubeMusicAccess.get_or_create_album_with_image_id_async(
            session=session,
            raw=raw,
            artist_map=artist_map,
            provider_id=provider_id,
            image_id=image_id,
        )

    @staticmethod
    async def get_or_create_track_async(
        session: AsyncSession,
        raw: "YoutubeMusicTrack",
        artist_map: dict[str, "ArtistRow"],
        album_row: "AlbumRow",
        provider_id: int,
    ) -> Result["TrackRow"]:
        a_result_img = await ImageDownload.download_and_create_internal_image_async(
            session=session, url=raw.thumbnail_url
        )
        if a_result_img.is_not_ok():
            logger.error(f"Error creating image: {a_result_img.info()}")
            return Result(code=a_result_img.code(), message=a_result_img.message())
        image_id = a_result_img.result().id

        # Album/artist pages may provide a map containing only the album artist.
        # Resolve all additional track credits together instead of silently losing them.
        missing = list(dict.fromkeys(name for name in raw.artists if name not in artist_map))
        if missing:
            additional = await YoutubeMusicAccess.get_or_create_track_artists_async(
                session=session, names=missing, provider_id=provider_id, image_id=image_id
            )
            if additional.is_not_ok():
                logger.error(f"Could not preserve track collaborators. {additional.info()}")
                return Result(code=additional.code(), message=additional.message())
            artist_map = {**artist_map, **additional.result()}

        return await YoutubeMusicAccess.get_or_create_track_with_image_id_async(
            session=session,
            raw=raw,
            artist_map=artist_map,
            album_row=album_row,
            provider_id=provider_id,
            image_id=image_id,
        )

    @staticmethod
    async def add_track_async(
        session: AsyncSession,
        youtube_id: str,
    ) -> Result[BaseSongWithAlbumResponse]:
        """Add a track from youtube_id. If not in DB, fetch from API and populate."""
        a_result_db_track = await YoutubeMusicAccess.get_track_by_youtube_id_async(
            session=session, youtube_id=youtube_id
        )

        if a_result_db_track.is_ok():
            db_track = a_result_db_track.result()
            core_media = db_track.core_song
            return await YoutubeMusic._build_track_response(
                session=session, db_track=db_track, public_id=core_media.public_id
            )

        if a_result_db_track.code() != ResultCode.NOT_FOUND:
            logger.error(f"Error getting track from DB. {a_result_db_track.info()}")
            return Result(code=a_result_db_track.code(), message=a_result_db_track.message())

        a_result_track_api = await YoutubeMusicApi.get_track_info_async(youtube_id=youtube_id)
        if a_result_track_api.is_not_ok():
            logger.error(f"Error getting track from API. {a_result_track_api.info()}")
            return Result(code=a_result_track_api.code(), message=a_result_track_api.message())

        track_api: YoutubeMusicTrack = a_result_track_api.result()

        a_result_album_api: Result[YoutubeMusicAlbum]
        if track_api.album_youtube_id:
            a_result_album_api = await YoutubeMusicApi.get_album_info_async(
                youtube_id=track_api.album_youtube_id
            )
            if a_result_album_api.is_not_ok():
                logger.error(f"Error getting album from API. {a_result_album_api.info()}")
                return Result(code=a_result_album_api.code(), message=a_result_album_api.message())
            album_api: YoutubeMusicAlbum = a_result_album_api.result()
        else:
            logger.info(
                f"No album_youtube_id for album '{track_api.album}', creating from track metadata"
            )
            album_api = YoutubeMusicAlbum(
                youtube_id=None,
                title=track_api.album,
                artists=track_api.artists,
                release_year=track_api.release_year,
                thumbnail_url=track_api.thumbnail_url,
            )

        a_result_provider_id = await YoutubeMusic.get_provider_id()
        if a_result_provider_id.is_not_ok():
            return Result(code=a_result_provider_id.code(), message=a_result_provider_id.message())
        provider_id = a_result_provider_id.result()

        artist_map: dict[str, ArtistRow] = {}
        for artist_name in track_api.artists:
            artist_api = YoutubeMusicArtist(
                youtube_id=None,
                name=artist_name,
                thumbnail_url=track_api.thumbnail_url,
            )
            a_result_artist = await YoutubeMusic.get_or_create_artist_async(
                session=session, raw=artist_api, provider_id=provider_id
            )
            if a_result_artist.is_ok():
                artist_map[artist_name] = a_result_artist.result()

        a_result_album = await YoutubeMusic.get_or_create_album_async(
            session=session,
            raw=album_api,
            artist_map=artist_map,
            provider_id=provider_id,
        )
        if a_result_album.is_not_ok():
            return Result(code=a_result_album.code(), message=a_result_album.message())
        album_row = a_result_album.result()

        a_result_track = await YoutubeMusic.get_or_create_track_async(
            session=session,
            raw=track_api,
            artist_map=artist_map,
            album_row=album_row,
            provider_id=provider_id,
        )
        if a_result_track.is_not_ok():
            return Result(code=a_result_track.code(), message=a_result_track.message())
        db_track = a_result_track.result()

        core_media = db_track.core_song
        return await YoutubeMusic._build_track_response(
            session=session, db_track=db_track, public_id=core_media.public_id
        )

    @staticmethod
    async def add_album_async(
        session: AsyncSession,
        youtube_id: str,
    ) -> Result[BaseAlbumWithSongsResponse]:
        """Add an album from youtube_id. If not in DB, fetch from API and populate."""
        a_result_db_album = await YoutubeMusicAccess.get_album_by_youtube_id_async(
            session=session, youtube_id=youtube_id
        )

        if a_result_db_album.is_ok():
            db_album = a_result_db_album.result()
            core_media = db_album.core_album
            return await YoutubeMusic._build_album_response(
                session=session, db_album=db_album, public_id=core_media.public_id
            )

        if a_result_db_album.code() != ResultCode.NOT_FOUND:
            logger.error(f"Error getting album from DB. {a_result_db_album.info()}")
            return Result(code=a_result_db_album.code(), message=a_result_db_album.message())

        a_result_album_api = await YoutubeMusicApi.get_album_info_async(youtube_id=youtube_id)
        if a_result_album_api.is_not_ok():
            logger.error(f"Error getting album from API. {a_result_album_api.info()}")
            return Result(code=a_result_album_api.code(), message=a_result_album_api.message())

        album_api: YoutubeMusicAlbum = a_result_album_api.result()

        a_result_album_tracks_api = await YoutubeMusicApi.get_album_tracks_async(
            youtube_id=youtube_id
        )
        if a_result_album_tracks_api.is_not_ok():
            logger.error(f"Error getting album tracks from API. {a_result_album_tracks_api.info()}")
            return Result(
                code=a_result_album_tracks_api.code(),
                message=a_result_album_tracks_api.message(),
            )

        tracks_api: list[YoutubeMusicTrack] = a_result_album_tracks_api.result()

        a_result_provider_id = await YoutubeMusic.get_provider_id()
        if a_result_provider_id.is_not_ok():
            return Result(code=a_result_provider_id.code(), message=a_result_provider_id.message())
        provider_id = a_result_provider_id.result()

        artist_map: dict[str, ArtistRow] = {}
        for artist_name in album_api.artists:
            artist_api = YoutubeMusicArtist(
                youtube_id=None,
                name=artist_name,
                thumbnail_url=album_api.thumbnail_url,
            )
            a_result_artist = await YoutubeMusic.get_or_create_artist_async(
                session=session, raw=artist_api, provider_id=provider_id
            )
            if a_result_artist.is_ok():
                artist_map[artist_name] = a_result_artist.result()

        a_result_stored = await YoutubeMusicAccess.get_tracks_by_youtube_ids_async(
            session=session, youtube_ids=[track.youtube_id for track in tracks_api]
        )
        if a_result_stored.is_not_ok():
            logger.error(f"Error getting stored album tracks. {a_result_stored.info()}")
            return Result(code=a_result_stored.code(), message=a_result_stored.message())
        stored_tracks = a_result_stored.result()

        # Tracks added before the album may sit in an album known only by name.
        # Give that album its real id instead of creating a second one.
        unknown_albums = YoutubeMusic._albums_with_unknown_id(tracks=stored_tracks)
        album_row: AlbumRow
        if unknown_albums:
            a_result_album = await YoutubeMusic._give_album_its_youtube_id_async(
                session=session,
                album_row=unknown_albums[0],
                raw=album_api,
                artist_map=artist_map,
            )
        else:
            a_result_album = await YoutubeMusic.get_or_create_album_async(
                session=session,
                raw=album_api,
                artist_map=artist_map,
                provider_id=provider_id,
            )
        if a_result_album.is_not_ok():
            return Result(code=a_result_album.code(), message=a_result_album.message())
        album_row = a_result_album.result()

        a_result_moved = await YoutubeMusic._collect_album_tracks_async(
            session=session, album_row=album_row, tracks_api=tracks_api, stored_tracks=stored_tracks
        )
        if a_result_moved.is_not_ok():
            return Result(code=a_result_moved.code(), message=a_result_moved.message())

        stored_ids = {track.youtube_id for track in stored_tracks}
        for track_api in tracks_api:
            if track_api.youtube_id in stored_ids:
                continue
            await YoutubeMusic.get_or_create_track_async(
                session=session,
                raw=track_api,
                artist_map=artist_map,
                album_row=album_row,
                provider_id=provider_id,
            )

        core_media = album_row.core_album
        return await YoutubeMusic._build_album_response(
            session=session, db_album=album_row, public_id=core_media.public_id
        )

    @staticmethod
    def _albums_with_unknown_id(tracks: list["TrackRow"]) -> list["AlbumRow"]:
        """The albums without a YouTube Music id holding tracks, most tracks first."""

        counts: Counter[int] = Counter(
            track.album_id for track in tracks if track.album.youtube_id is None
        )
        albums = {track.album_id: track.album for track in tracks}
        return [albums[album_id] for album_id, _ in counts.most_common()]

    @staticmethod
    async def _give_album_its_youtube_id_async(
        session: AsyncSession,
        album_row: "AlbumRow",
        raw: "YoutubeMusicAlbum",
        artist_map: dict[str, "ArtistRow"],
    ) -> Result["AlbumRow"]:
        """Give an album known only by name the id, artwork and data of the real one."""

        a_result_img = await ImageDownload.download_and_create_internal_image_async(
            session=session, url=raw.thumbnail_url
        )
        if a_result_img.is_not_ok():
            logger.error(f"Error creating image: {a_result_img.info()}")
            return Result(code=a_result_img.code(), message=a_result_img.message())

        a_result_album = await YoutubeMusicAccess.give_album_its_youtube_id_async(
            session=session,
            album_row=album_row,
            raw=raw,
            artist_map=artist_map,
            image_id=a_result_img.result().id,
        )
        if a_result_album.is_not_ok():
            logger.error(f"Error setting the album's YouTube Music id. {a_result_album.info()}")
        return a_result_album

    @staticmethod
    async def _collect_album_tracks_async(
        session: AsyncSession,
        album_row: "AlbumRow",
        tracks_api: list[YoutubeMusicTrack],
        stored_tracks: list["TrackRow"],
    ) -> Result[AlbumMergeSummary]:
        """Move the album's stored tracks into album_row and remove emptied duplicates.

        Takes tracks from album_row itself and from albums without a YouTube Music id.
        Tracks in another album with a real id (a single, say) stay there.
        """

        positions = {track.youtube_id: track for track in tracks_api}
        to_move = [
            track
            for track in stored_tracks
            if track.album_id == album_row.id or track.album.youtube_id is None
        ]
        previous_albums = {
            track.album_id: track.album for track in to_move if track.album_id != album_row.id
        }

        a_result_moved = await YoutubeMusicAccess.move_tracks_to_album_async(
            session=session,
            album_row=album_row,
            placements=[
                TrackPlacement(
                    track_id=track.id,
                    track_number=positions[track.youtube_id].track_number,
                    disc_number=positions[track.youtube_id].disc_number,
                )
                for track in to_move
            ],
        )
        if a_result_moved.is_not_ok():
            logger.error(f"Error moving tracks into album. {a_result_moved.info()}")
            return Result(code=a_result_moved.code(), message=a_result_moved.message())

        summary = AlbumMergeSummary(tracks_moved=a_result_moved.result())
        for previous in previous_albums.values():
            if previous.tracks:
                continue
            a_result_merged = await YoutubeMusicAccess.merge_album_into_async(
                session=session, source=previous, target=album_row
            )
            if a_result_merged.is_not_ok():
                logger.error(f"Error merging duplicate album. {a_result_merged.info()}")
                return Result(code=a_result_merged.code(), message=a_result_merged.message())
            summary.albums_removed += 1

        return Result(code=ResultCode.OK, message="OK", result=summary)

    @staticmethod
    async def merge_duplicate_album_async(
        session: AsyncSession, youtube_id: str
    ) -> Result[AlbumMergeSummary]:
        """Bring tracks stored under a name-only twin of the album back into it."""

        a_result_album = await YoutubeMusicAccess.get_album_by_youtube_id_async(
            session=session, youtube_id=youtube_id
        )
        if a_result_album.is_not_ok():
            logger.error(f"Error getting album {youtube_id}. {a_result_album.info()}")
            return Result(code=a_result_album.code(), message=a_result_album.message())
        album_row = a_result_album.result()

        a_result_tracks_api = await YoutubeMusicApi.get_album_tracks_async(youtube_id=youtube_id)
        if a_result_tracks_api.is_not_ok():
            logger.error(f"Error getting album tracks from API. {a_result_tracks_api.info()}")
            return Result(code=a_result_tracks_api.code(), message=a_result_tracks_api.message())
        tracks_api = a_result_tracks_api.result()

        a_result_stored = await YoutubeMusicAccess.get_tracks_by_youtube_ids_async(
            session=session, youtube_ids=[track.youtube_id for track in tracks_api]
        )
        if a_result_stored.is_not_ok():
            logger.error(f"Error getting stored album tracks. {a_result_stored.info()}")
            return Result(code=a_result_stored.code(), message=a_result_stored.message())
        # Only the tracks still in a name-only album need to move.
        strays = [track for track in a_result_stored.result() if track.album.youtube_id is None]
        if not strays:
            return Result(code=ResultCode.OK, message="OK", result=AlbumMergeSummary())

        return await YoutubeMusic._collect_album_tracks_async(
            session=session, album_row=album_row, tracks_api=tracks_api, stored_tracks=strays
        )

    @staticmethod
    async def _give_artist_its_youtube_id_async(
        session: AsyncSession, artist_row: "ArtistRow", raw: "YoutubeMusicArtist"
    ) -> Result["ArtistRow"]:
        """Give an artist known only by name the id, portrait and name of the real one."""

        a_result_img = await ImageDownload.download_and_create_internal_image_async(
            session=session, url=raw.thumbnail_url
        )
        image_id: int = artist_row.image_id
        if a_result_img.is_ok():
            image_id = a_result_img.result().id
        else:
            logger.warning(f"Keeping the artist's current image. {a_result_img.info()}")

        a_result_artist = await YoutubeMusicAccess.give_artist_its_youtube_id_async(
            session=session, artist_row=artist_row, raw=raw, image_id=image_id
        )
        if a_result_artist.is_not_ok():
            logger.error(f"Error setting the artist's YouTube Music id. {a_result_artist.info()}")
        return a_result_artist

    @staticmethod
    async def merge_duplicate_artists_async(session: AsyncSession) -> Result[int]:
        """Merge each artist known only by name into the one real artist with its name.

        Returns how many artists were merged.
        """

        a_result_pairs = await YoutubeMusicAccess.get_artists_with_unknown_id_twin_async(
            session=session
        )
        if a_result_pairs.is_not_ok():
            logger.error(f"Error finding duplicate artists. {a_result_pairs.info()}")
            return Result(code=a_result_pairs.code(), message=a_result_pairs.message())

        merged = 0
        for unknown, real in a_result_pairs.result():
            a_result_merged = await YoutubeMusicAccess.merge_artist_into_async(
                session=session, source=unknown, target=real
            )
            if a_result_merged.is_not_ok():
                logger.error(f"Error merging artist {unknown.id}. {a_result_merged.info()}")
                return Result(code=a_result_merged.code(), message=a_result_merged.message())
            merged += 1
        return Result(code=ResultCode.OK, message="OK", result=merged)

    @staticmethod
    async def get_albums_to_merge_async(session: AsyncSession) -> Result[list[str]]:
        """Ids of albums that may have a name-only duplicate holding some of their tracks."""

        a_result = await YoutubeMusicAccess.get_albums_with_unknown_id_twin_async(session=session)
        if a_result.is_not_ok():
            logger.error(f"Error finding duplicate albums. {a_result.info()}")
            return Result(code=a_result.code(), message=a_result.message())
        return Result(
            code=ResultCode.OK,
            message="OK",
            result=[album.youtube_id for album in a_result.result() if album.youtube_id],
        )

    @staticmethod
    async def add_artist_async(
        session: AsyncSession,
        youtube_id: str,
    ) -> Result[BaseArtistResponse]:
        """Add an artist from youtube_id. If not in DB, fetch from API and populate."""
        a_result_db_artist = await YoutubeMusicAccess.get_artist_by_youtube_id_async(
            session=session, youtube_id=youtube_id
        )

        if a_result_db_artist.is_ok():
            db_artist = a_result_db_artist.result()
            core_media = db_artist.core_artist
            return await YoutubeMusic._build_artist_response(
                session=session, db_artist=db_artist, public_id=core_media.public_id
            )

        if a_result_db_artist.code() != ResultCode.NOT_FOUND:
            logger.error(f"Error getting artist from DB. {a_result_db_artist.info()}")
            return Result(code=a_result_db_artist.code(), message=a_result_db_artist.message())

        a_result_artist_api = await YoutubeMusicApi.get_artist_info_async(youtube_id=youtube_id)
        if a_result_artist_api.is_not_ok():
            logger.error(f"Error getting artist from API. {a_result_artist_api.info()}")
            return Result(code=a_result_artist_api.code(), message=a_result_artist_api.message())

        artist_api: YoutubeMusicArtist = a_result_artist_api.result()

        a_result_artist_top_songs_api = await YoutubeMusicApi.get_artist_top_songs_async(
            youtube_id=youtube_id
        )
        if a_result_artist_top_songs_api.is_not_ok():
            logger.error(
                f"Error getting artist top songs from API. {a_result_artist_top_songs_api.info()}"
            )

        tracks_api: list[YoutubeMusicTrack] = (
            a_result_artist_top_songs_api.result() if a_result_artist_top_songs_api.is_ok() else []
        )

        a_result_provider_id = await YoutubeMusic.get_provider_id()
        if a_result_provider_id.is_not_ok():
            return Result(code=a_result_provider_id.code(), message=a_result_provider_id.message())
        provider_id = a_result_provider_id.result()

        # Tracks added before the artist may credit an artist known only by this name.
        # Give that artist its real id instead of creating a second one.
        a_result_by_name = await YoutubeMusicAccess.get_artist_known_only_by_name_async(
            session=session, name=artist_api.name
        )
        if a_result_by_name.is_ok():
            a_result_artist = await YoutubeMusic._give_artist_its_youtube_id_async(
                session=session, artist_row=a_result_by_name.result(), raw=artist_api
            )
        elif a_result_by_name.code() == ResultCode.NOT_FOUND:
            a_result_artist = await YoutubeMusic.get_or_create_artist_async(
                session=session, raw=artist_api, provider_id=provider_id
            )
        else:
            logger.error(f"Error looking up artist by name. {a_result_by_name.info()}")
            return Result(code=a_result_by_name.code(), message=a_result_by_name.message())
        if a_result_artist.is_not_ok():
            return Result(code=a_result_artist.code(), message=a_result_artist.message())
        artist_row = a_result_artist.result()

        album_artist_map: dict[str, AlbumRow] = {}
        for track_api in tracks_api:
            album_api = YoutubeMusicAlbum(
                youtube_id=None,
                title=track_api.album,
                artists=track_api.artists,
                release_year=None,
                thumbnail_url=track_api.thumbnail_url,
            )
            a_result_album = await YoutubeMusic.get_or_create_album_async(
                session=session,
                raw=album_api,
                artist_map={},
                provider_id=provider_id,
            )
            if a_result_album.is_ok():
                album_artist_map[track_api.album] = a_result_album.result()

        for track_api in tracks_api:
            album_row = album_artist_map.get(track_api.album)
            if not album_row:
                continue
            await YoutubeMusic.get_or_create_track_async(
                session=session,
                raw=track_api,
                artist_map={artist_row.name: artist_row},
                album_row=album_row,
                provider_id=provider_id,
            )

        core_media = artist_row.core_artist
        return await YoutubeMusic._build_artist_response(
            session=session, db_artist=artist_row, public_id=core_media.public_id
        )

    @staticmethod
    @time_it
    async def get_track_async(
        session: AsyncSession,
        public_id: str,
    ) -> Result[BaseSongWithAlbumResponse]:
        try:
            a_result_db_track = await YoutubeMusicAccess.get_track_by_public_id_async(
                session=session, public_id=public_id
            )
            if a_result_db_track.is_not_ok():
                logger.error(f"Error getting track from DB. {a_result_db_track.info()}")
                return Result(
                    code=a_result_db_track.code(),
                    message=a_result_db_track.message(),
                )

            db_track = a_result_db_track.result()

            artists = await YoutubeMusicAccess.get_artists_from_track_async(
                session=session, track=db_track
            )

            artists_list: list[BaseArtistResponse] = []
            if artists.is_ok():
                for artist in artists.result():
                    core_artist = artist.core_artist
                    a_result_artist_image_url: Result[
                        str
                    ] = await Image.get_internal_image_url_async(image=artist.image)
                    if a_result_artist_image_url.is_not_ok():
                        logger.error(
                            f"Error getting artist image URL. {a_result_artist_image_url.info()}"
                        )
                        return Result[BaseSongWithAlbumResponse].from_result(
                            a_result_artist_image_url
                        )

                    artists_list.append(
                        BaseArtistResponse(
                            provider=YoutubeMusic.provider_name,
                            publicId=core_artist.public_id,
                            url=f"/artist/{core_artist.public_id}",
                            providerUrl=YoutubeMusicAccess.artist_provider_url(
                                youtube_id=artist.youtube_id
                            ),
                            name=artist.name,
                            imageUrl=a_result_artist_image_url.result(),
                            dominantColor=artist.image.dominant_color,
                        )
                    )

            a_result_image_url: Result[str] = await Image.get_internal_image_url_async(
                image=db_track.image
            )
            if a_result_image_url.is_not_ok():
                logger.error(f"Error getting track image URL. {a_result_image_url.info()}")
                return Result[BaseSongWithAlbumResponse].from_result(a_result_image_url)

            image_url = a_result_image_url.result()
            dominant_color = db_track.image.dominant_color

            is_downloaded = db_track.storage_object is not None
            audio_src = Storage.get_public_url(db_track.storage_object) if is_downloaded else None

            album_data = BaseAlbumWithoutSongsResponse(
                provider=YoutubeMusic.provider_name,
                publicId=db_track.album.core_album.public_id,
                url=f"/album/{db_track.album.core_album.public_id}",
                providerUrl=YoutubeMusicAccess.album_provider_url(
                    youtube_id=db_track.album.youtube_id
                ),
                name=db_track.album.title,
                artists=[],
                releaseDate=db_track.album.release_date,
                imageUrl=image_url,
                dominantColor=dominant_color,
            )

            response = YoutubeMusicTrackResponse(
                explicit=db_track.core_song.is_explicit,
                explicitSource=db_track.core_song.explicit_source,
                provider=YoutubeMusic.provider_name,
                youtubeId=db_track.youtube_id,
                publicId=public_id,
                providerUrl=f"https://music.youtube.com/watch?v={db_track.youtube_id}",
                name=db_track.title,
                duration_ms=db_track.duration_ms,
                trackNumber=db_track.track_number,
                discNumber=db_track.disc_number,
                imageUrl=image_url,
                audioUrl=audio_src,
                downloaded=is_downloaded,
                artists=artists_list,
                album=album_data,
                dominantColor=dominant_color,
            )

            return Result(code=ResultCode.OK, message="OK", result=response)

        except Exception as e:
            logger.error(f"Failed to get track: {e}")
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to get track: {e}",
            )

    @staticmethod
    @time_it
    async def get_album_async(
        session: AsyncSession,
        public_id: str,
    ) -> Result[BaseAlbumWithSongsResponse]:
        try:
            a_result_db_album = await YoutubeMusicAccess.get_album_by_public_id_async(
                session=session, public_id=public_id
            )
            if a_result_db_album.is_not_ok():
                logger.error(f"Error getting album from DB. {a_result_db_album.info()}")
                return Result(
                    code=a_result_db_album.code(),
                    message=a_result_db_album.message(),
                )

            return await YoutubeMusic._build_album_response(
                session=session, db_album=a_result_db_album.result(), public_id=public_id
            )

        except Exception as e:
            logger.error(f"Failed to get album: {e}")
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to get album: {e}",
            )

    @staticmethod
    async def get_artist_async(
        session: AsyncSession,
        public_id: str,
    ) -> Result[BaseArtistResponse]:
        try:
            a_result_db_artist = await YoutubeMusicAccess.get_artist_by_public_id_async(
                session=session, public_id=public_id
            )
            if a_result_db_artist.is_not_ok():
                logger.error(f"Error getting artist from DB. {a_result_db_artist.info()}")
                return Result(
                    code=a_result_db_artist.code(),
                    message=a_result_db_artist.message(),
                )

            return await YoutubeMusic._build_artist_response(
                session=session, db_artist=a_result_db_artist.result(), public_id=public_id
            )

        except Exception as e:
            logger.error(f"Failed to get artist: {e}")
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to get artist: {e}",
            )

    @staticmethod
    @time_it
    async def search_media_async(
        session: AsyncSession,
        query: str,
        limit: int = 15,
        media_type: str | None = None,
    ) -> Result[list[BaseSearchResultsItem]]:
        """Search YouTube Music and return songs, artists, albums and playlists."""

        (
            a_tracks,
            a_artists,
            a_albums,
            a_playlists,
        ) = await asyncio.gather(
            (
                YoutubeMusicApi.search_track_async(query=query, max_results=limit)
                if media_type in (None, "song")
                else asyncio.sleep(0, result=Result(code=ResultCode.OK, message="OK", result=[]))
            ),
            (
                YoutubeMusicApi.search_artists_async(query=query, max_results=limit)
                if media_type in (None, "artist")
                else asyncio.sleep(0, result=Result(code=ResultCode.OK, message="OK", result=[]))
            ),
            (
                YoutubeMusicApi.search_albums_async(query=query, max_results=limit)
                if media_type in (None, "album")
                else asyncio.sleep(0, result=Result(code=ResultCode.OK, message="OK", result=[]))
            ),
            (
                YoutubeMusicApi.search_playlists_async(query=query, max_results=limit)
                if media_type in (None, "playlist")
                else asyncio.sleep(0, result=Result(code=ResultCode.OK, message="OK", result=[]))
            ),
        )

        result: list[BaseSearchResultsItem] = []

        if a_tracks.is_ok():
            tracks = a_tracks.result()
            downloaded_a: Result[
                dict[str, str]
            ] = await YoutubeMusicAccess.get_downloaded_youtube_public_ids_async(
                session=session,
                youtube_ids=[t.youtube_id for t in tracks],
            )
            if downloaded_a.is_not_ok():
                logger.error(f"Error getting downloaded YouTube IDs. {downloaded_a.info()}")
                downloaded_ids: dict[str, str] = {}
            else:
                downloaded_ids: dict[str, str] = downloaded_a.result()
            for track in tracks:
                result.append(
                    BaseSearchResultsItem(
                        type="song",
                        name=track.title,
                        providerUrl=f"https://music.youtube.com/watch?v={track.youtube_id}",
                        imageUrl=track.thumbnail_url,
                        artists=[
                            ArtistSearchResultsItem(name=name, url="") for name in track.artists
                        ],
                        provider=YoutubeMusic.provider_name,
                        downloaded=track.youtube_id in downloaded_ids,
                        publicId=downloaded_ids.get(track.youtube_id),
                        url=None,
                    )
                )

        else:
            logger.error(f"YouTube Music track search error: {a_tracks.info()}")

        if a_artists.is_ok():
            artists_result = a_artists.result()
            artist_a: Result[
                dict[str, str]
            ] = await YoutubeMusicAccess.get_artist_public_ids_by_youtube_ids_async(
                session=session,
                youtube_ids=[a.youtube_id for a in artists_result],
            )
            if artist_a.is_not_ok():
                logger.error(f"Error getting artist public IDs. {artist_a.info()}")
                artist_public_ids: dict[str, str] = {}
            else:
                artist_public_ids: dict[str, str] = artist_a.result()
            for artist in artists_result:
                result.append(
                    BaseSearchResultsItem(
                        type="artist",
                        name=artist.name,
                        providerUrl=YoutubeMusicAccess.artist_provider_url(
                            youtube_id=artist.youtube_id
                        ),
                        imageUrl=artist.thumbnail_url,
                        artists=[],
                        provider=YoutubeMusic.provider_name,
                        downloaded=None,
                        url=(
                            f"/artist/{artist_public_ids[artist.youtube_id]}"
                            if artist.youtube_id in artist_public_ids
                            else None
                        ),
                    )
                )
        else:
            logger.error(f"YouTube Music artist search error: {a_artists.info()}")

        if a_albums.is_ok():
            albums_result = a_albums.result()
            album_a: Result[
                dict[str, tuple[str, bool]]
            ] = await YoutubeMusicAccess.get_search_album_availability_async(
                session=session,
                youtube_ids=[al.youtube_id for al in albums_result],
            )
            if album_a.is_not_ok():
                logger.error(f"Error getting album public IDs. {album_a.info()}")
                album_availability: dict[str, tuple[str, bool]] = {}
            else:
                album_availability = album_a.result()
            for album in albums_result:
                public_id, downloaded = album_availability.get(album.youtube_id, (None, False))
                result.append(
                    BaseSearchResultsItem(
                        type="album",
                        name=album.title,
                        providerUrl=f"https://music.youtube.com/browse/{album.youtube_id}",
                        imageUrl=album.thumbnail_url,
                        artists=[
                            ArtistSearchResultsItem(name=name, url="") for name in album.artists
                        ],
                        provider=YoutubeMusic.provider_name,
                        publicId=public_id,
                        downloaded=downloaded,
                        url=f"/album/{public_id}" if public_id else None,
                    )
                )
        else:
            logger.error(f"YouTube Music album search error: {a_albums.info()}")

        if a_playlists.is_ok():
            playlists_result = a_playlists.result()
            playlist_a: Result[
                dict[str, str]
            ] = await YoutubeMusicAccess.get_playlist_public_ids_by_youtube_ids_async(
                session=session,
                youtube_ids=[p.youtube_id for p in playlists_result],
            )
            if playlist_a.is_not_ok():
                logger.error(f"Error getting playlist public IDs. {playlist_a.info()}")
                playlist_public_ids: dict[str, str] = {}
            else:
                playlist_public_ids: dict[str, str] = playlist_a.result()
            for playlist in playlists_result:
                result.append(
                    BaseSearchResultsItem(
                        type="playlist",
                        name=playlist.title,
                        providerUrl=f"https://music.youtube.com/browse/{playlist.youtube_id}",
                        imageUrl=playlist.thumbnail_url,
                        artists=(
                            [ArtistSearchResultsItem(name=playlist.author, url="")]
                            if playlist.author
                            else []
                        ),
                        provider=YoutubeMusic.provider_name,
                        downloaded=None,
                        url=(
                            f"/playlist/{playlist_public_ids[playlist.youtube_id]}"
                            if playlist.youtube_id in playlist_public_ids
                            else None
                        ),
                    )
                )
        else:
            logger.error(f"YouTube Music playlist search error: {a_playlists.info()}")

        if not result:
            return Result(code=ResultCode.NOT_FOUND, message="No results found")

        return Result(code=ResultCode.OK, message="OK", result=result)

    @staticmethod
    @time_it
    async def get_artists_async(
        session: AsyncSession,
        public_ids: list[str],
    ) -> Result[list[BaseArtistResponse]]:
        """Get YouTube Music artists by public_ids."""

        results: list[BaseArtistResponse] = []
        for public_id in public_ids:
            a_result: Result[BaseArtistResponse] = await YoutubeMusic.get_artist_async(
                session=session, public_id=public_id
            )
            if a_result.is_not_ok():
                logger.error(f"Error getting YouTube Music artist. {a_result.info()}")
                continue

            results.append(a_result.result())

        if not results:
            return Result(code=ResultCode.NOT_FOUND, message="Artists not found")

        return Result(code=ResultCode.OK, message="OK", result=results)

    @staticmethod
    async def _get_or_create_playlist_track_async(
        session: AsyncSession,
        raw_track: "YoutubeMusicPlaylistTrack",
        provider_id: int,
    ) -> Result["TrackRow"]:
        """Persist a single playlist track (with synthesized album/artists) if missing."""

        a_result_existing = await YoutubeMusicAccess.get_track_by_youtube_id_async(
            session=session, youtube_id=raw_track.youtube_id
        )
        if a_result_existing.is_ok():
            return a_result_existing

        if a_result_existing.code() != ResultCode.NOT_FOUND:
            logger.error(f"Error getting track from DB. {a_result_existing.info()}")
            return Result(code=a_result_existing.code(), message=a_result_existing.message())

        artist_map: dict[str, ArtistRow] = {}
        for artist_name in raw_track.artists:
            artist_api = YoutubeMusicArtist(
                youtube_id=None,
                name=artist_name,
                thumbnail_url=raw_track.thumbnail_url,
            )
            a_result_artist = await YoutubeMusic.get_or_create_artist_async(
                session=session, raw=artist_api, provider_id=provider_id
            )
            if a_result_artist.is_ok():
                artist_map[artist_name] = a_result_artist.result()

        album_api = YoutubeMusicAlbum(
            youtube_id=None,
            title=raw_track.album,
            artists=raw_track.artists,
            release_year=None,
            thumbnail_url=raw_track.thumbnail_url,
        )
        a_result_album = await YoutubeMusic.get_or_create_album_async(
            session=session,
            raw=album_api,
            artist_map=artist_map,
            provider_id=provider_id,
        )
        if a_result_album.is_not_ok():
            return Result(code=a_result_album.code(), message=a_result_album.message())
        album_row = a_result_album.result()

        track_api = YoutubeMusicTrack(
            youtube_id=raw_track.youtube_id,
            title=raw_track.title,
            artists=raw_track.artists,
            album=raw_track.album,
            album_youtube_id=None,
            duration_ms=raw_track.duration_ms,
            thumbnail_url=raw_track.thumbnail_url,
        )
        return await YoutubeMusic.get_or_create_track_async(
            session=session,
            raw=track_api,
            artist_map=artist_map,
            album_row=album_row,
            provider_id=provider_id,
        )

    @staticmethod
    async def _persist_playlist_async(
        session: AsyncSession,
        youtube_id: str,
    ) -> Result["PlaylistRow"]:
        """Return the playlist row from DB, fetching from the API and persisting it if missing."""

        a_result_db = await YoutubeMusicAccess.get_playlist_by_youtube_id_async(
            session=session, youtube_id=youtube_id
        )
        if a_result_db.is_ok():
            return a_result_db

        if a_result_db.code() != ResultCode.NOT_FOUND:
            logger.error(f"Error getting playlist from DB. {a_result_db.info()}")
            return Result(code=a_result_db.code(), message=a_result_db.message())

        a_result_api = await YoutubeMusicApi.get_playlist_info_async(playlist_id=youtube_id)
        if a_result_api.is_not_ok():
            logger.error(f"Error getting playlist from API. {a_result_api.info()}")
            return Result(code=a_result_api.code(), message=a_result_api.message())

        raw_playlist: YoutubeMusicPlaylist = a_result_api.result()

        a_result_provider_id = await YoutubeMusic.get_provider_id()
        if a_result_provider_id.is_not_ok():
            return Result(
                code=a_result_provider_id.code(),
                message=a_result_provider_id.message(),
            )
        provider_id = a_result_provider_id.result()

        track_row_map: dict[str, TrackRow] = {}
        for raw_track in raw_playlist.tracks:
            a_result_track = await YoutubeMusic._get_or_create_playlist_track_async(
                session=session, raw_track=raw_track, provider_id=provider_id
            )
            if a_result_track.is_ok():
                track_row_map[raw_track.youtube_id] = a_result_track.result()

        playlist_image_id: int | None = None
        if raw_playlist.thumbnail_url:
            a_result_img = await YoutubeMusic.get_or_create_image_async(
                session=session, url=raw_playlist.thumbnail_url
            )
            if a_result_img.is_ok():
                playlist_image_id = a_result_img.result().id

        a_result_created = await YoutubeMusicAccess.get_or_create_playlist_with_image_id_async(
            session=session,
            raw=raw_playlist,
            track_row_map=track_row_map,
            provider_id=provider_id,
            image_id=playlist_image_id,
        )
        if a_result_created.is_not_ok():
            logger.error(f"Error persisting playlist. {a_result_created.info()}")
            return Result(code=a_result_created.code(), message=a_result_created.message())

        # Re-fetch from DB so relationships are eagerly loaded for response building.
        return await YoutubeMusicAccess.get_playlist_by_youtube_id_async(
            session=session, youtube_id=youtube_id
        )

    @staticmethod
    async def add_playlist_async(
        session: AsyncSession,
        youtube_id: str,
    ) -> Result[BasePlaylistWithMediasResponse]:
        """Add a playlist from youtube_id. If not in DB, fetch from API and populate."""

        a_result_playlist = await YoutubeMusic._persist_playlist_async(
            session=session, youtube_id=youtube_id
        )
        if a_result_playlist.is_not_ok():
            return Result(code=a_result_playlist.code(), message=a_result_playlist.message())

        return await YoutubeMusic._build_playlist_with_medias_response(
            session=session, playlist_row=a_result_playlist.result()
        )

    @staticmethod
    async def get_playlists_from_db(
        session: AsyncSession,
        youtube_ids: list[str],
    ) -> Result[list["PlaylistRow"]]:
        """Get playlists from the database by their youtube_ids."""

        return await YoutubeMusicAccess.get_playlists_by_youtube_ids_async(
            session=session, youtube_ids=youtube_ids
        )

    @staticmethod
    async def get_playlists_async(
        session: AsyncSession,
        youtube_ids: list[str],
    ) -> Result[list["PlaylistRow"]]:
        """Ensure each playlist is persisted (DB-first, API only if missing) and return rows."""

        if not youtube_ids:
            return Result(code=ResultCode.OK, message="OK", result=[])

        a_result_existing = await YoutubeMusic.get_playlists_from_db(
            session=session, youtube_ids=youtube_ids
        )
        existing_playlists: list[PlaylistRow] = (
            a_result_existing.result() if a_result_existing.is_ok() else []
        )
        existing_ids: set[str] = {p.youtube_id for p in existing_playlists}
        missing_ids: list[str] = [yid for yid in youtube_ids if yid not in existing_ids]

        for youtube_id in missing_ids:
            a_result_persist = await YoutubeMusic._persist_playlist_async(
                session=session, youtube_id=youtube_id
            )
            if a_result_persist.is_not_ok():
                logger.error(f"Error persisting playlist {youtube_id}. {a_result_persist.info()}")

        if not missing_ids:
            return a_result_existing

        return await YoutubeMusic.get_playlists_from_db(session=session, youtube_ids=youtube_ids)

    @staticmethod
    async def _build_playlist_with_medias_response(
        session: AsyncSession,
        playlist_row: "PlaylistRow",
    ) -> Result[BasePlaylistWithMediasResponse]:
        """Build a playlist-with-medias response from the database only."""

        a_result_links = await YoutubeMusicAccess.get_playlist_track_links_async(
            session=session, playlist_id=playlist_row.id
        )
        track_links = a_result_links.result() if a_result_links.is_ok() else []

        song_responses: list[PlaylistResponseItem[BaseSongWithAlbumResponse]] = []
        for link in track_links:
            a_result_track = await YoutubeMusic._build_track_response(
                session=session,
                db_track=link.track,
                public_id=link.track.core_song.public_id,
            )
            if a_result_track.is_not_ok():
                logger.error(f"Error building playlist track response. {a_result_track.info()}")
                continue

            track: BaseSongWithAlbumResponse = a_result_track.result()
            song_responses.append(
                PlaylistResponseItem(
                    item=BaseSongWithAlbumResponse(
                        explicit=track.explicit,
                        explicitSource=track.explicitSource,
                        provider=track.provider,
                        publicId=track.publicId,
                        providerUrl=track.providerUrl,
                        name=track.name,
                        artists=list(track.artists),
                        audioUrl=track.audioUrl,
                        downloaded=track.downloaded,
                        imageUrl=track.imageUrl,
                        dominantColor=track.dominantColor,
                        duration_ms=track.duration_ms,
                        discNumber=track.discNumber,
                        trackNumber=track.trackNumber,
                        album=track.album,
                    ),
                    addedAt=link.playlist_track.added_at,
                )
            )

        public_id = playlist_row.core_playlist.public_id
        a_result_image_url: Result[str] = await Image.get_internal_image_url_async(
            image=playlist_row.image
        )
        if a_result_image_url.is_not_ok():
            logger.error(f"Error getting playlist image URL. {a_result_image_url.info()}")
            return Result[BasePlaylistWithMediasResponse].from_result(a_result_image_url)
        image_url: str = a_result_image_url.result()

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=BasePlaylistWithMediasResponse(
                type="playlist",
                description=playlist_row.description or "",
                provider=YoutubeMusic.provider_name,
                publicId=public_id,
                url=f"/playlist/{public_id}",
                providerUrl=f"https://music.youtube.com/playlist?list={playlist_row.youtube_id}",
                name=playlist_row.name,
                medias=song_responses,
                contributors=[],
                imageUrl=image_url,
                owner=BaseArtistResponse(
                    provider=YoutubeMusic.provider_name,
                    publicId="",
                    url="",
                    providerUrl="",
                    name=playlist_row.owner,
                    imageUrl="",
                    dominantColor="",
                ),
            ),
        )

    @staticmethod
    async def start_download_async(
        session: AsyncSession,
        public_id: str,
        download_id: int,
        download_group_id: int,
        user_id: int,
    ) -> Result[BaseDownload]:
        """Create a YoutubeMusicDownload for the given track public_id."""

        a_result: Result[str] = await YoutubeMusicAccess.get_track_youtube_id_from_public_id_async(
            session=session, public_id=public_id
        )
        if a_result.is_not_ok():
            logger.error(
                f"Error getting youtube_id for public_id {public_id}: {a_result.message()}"
            )
            return Result(code=a_result.code(), message=a_result.message())

        youtube_id: str = a_result.result()

        a_result_track = await YoutubeMusicAccess.get_track_by_youtube_id_async(
            session=session, youtube_id=youtube_id
        )
        if a_result_track.is_not_ok():
            logger.error(
                f"Error getting track row for youtube_id {youtube_id}: {a_result_track.message()}"
            )
            return Result(code=a_result_track.code(), message=a_result_track.message())

        track = a_result_track.result()

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=YoutubeMusicDownload(
                public_id=public_id,
                download_id=download_id,
                download_group_id=download_group_id,
                user_id=user_id,
                track_id=track.id,
                youtube_id=youtube_id,
                download_url=track.download_url,
            ),
        )

    @staticmethod
    async def get_media_duration_ms_async(session: AsyncSession, public_id: str) -> Result[int]:
        """Get the duration of a YouTube Music track in milliseconds."""

        a_result: Result[str] = await YoutubeMusicAccess.get_track_youtube_id_from_public_id_async(
            session=session, public_id=public_id
        )
        if a_result.is_not_ok():
            return Result(code=a_result.code(), message=a_result.message())

        youtube_id: str = a_result.result()

        a_result_track = await YoutubeMusicAccess.get_track_by_youtube_id_async(
            session=session, youtube_id=youtube_id
        )
        if a_result_track.is_not_ok():
            return Result(code=a_result_track.code(), message=a_result_track.message())

        track = a_result_track.result()
        duration_ms = track.duration_ms or 0

        return Result(code=ResultCode.OK, message="OK", result=duration_ms)

    @staticmethod
    async def delete_media_async(session: AsyncSession, public_id: str) -> ResultCode:
        """Remove the media file for a YouTube Music track and reset its path in the database."""

        a_result_track = await YoutubeMusicAccess.get_track_by_public_id_async(
            session=session, public_id=public_id
        )
        if a_result_track.is_not_ok():
            logger.error(f"Error getting track for public id {public_id}. {a_result_track.info()}")
            return ResultCode(code=a_result_track.code(), message=a_result_track.message())

        track = a_result_track.result()

        if track.storage_object:
            full_path: str = track.storage_object.key
            await ObjectFiles.archive_async(full_path)

        a_result_clear: ResultCode = await YoutubeMusicAccess.update_track_path_async(
            session=session, track_id=track.id, storage_object_id=None
        )
        if a_result_clear.is_not_ok():
            logger.error(f"Error clearing track path. {a_result_clear.info()}")
            return ResultCode(code=a_result_clear.code(), message=a_result_clear.message())

        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    async def _build_track_response(
        session: AsyncSession,
        db_track: "TrackRow",
        public_id: str,
    ) -> Result[BaseSongWithAlbumResponse]:
        # Build response from database only - no API call needed
        artists = await YoutubeMusicAccess.get_artists_from_track_async(
            session=session, track=db_track
        )

        artists_list: list[BaseArtistResponse] = []
        if artists.is_ok():
            for artist in artists.result():
                core_artist = artist.core_artist
                a_result_artist_image_url: Result[str] = await Image.get_internal_image_url_async(
                    image=artist.image
                )
                if a_result_artist_image_url.is_not_ok():
                    logger.error(
                        f"Error getting artist image URL. {a_result_artist_image_url.info()}"
                    )
                    return Result[BaseSongWithAlbumResponse].from_result(a_result_artist_image_url)

                artists_list.append(
                    BaseArtistResponse(
                        provider=YoutubeMusic.provider_name,
                        publicId=core_artist.public_id,
                        url=f"/artist/{core_artist.public_id}",
                        providerUrl=YoutubeMusicAccess.artist_provider_url(
                            youtube_id=artist.youtube_id
                        ),
                        name=artist.name,
                        imageUrl=a_result_artist_image_url.result(),
                        dominantColor=artist.image.dominant_color,
                    )
                )

        a_result_image_url: Result[str] = await Image.get_internal_image_url_async(
            image=db_track.image
        )
        if a_result_image_url.is_not_ok():
            logger.error(f"Error getting track image URL. {a_result_image_url.info()}")
            return Result[BaseSongWithAlbumResponse].from_result(a_result_image_url)

        image_url = a_result_image_url.result()
        dominant_color = db_track.image.dominant_color

        is_downloaded = db_track.storage_object is not None
        audio_src = Storage.get_public_url(db_track.storage_object) if is_downloaded else None

        album_data = BaseAlbumWithoutSongsResponse(
            provider=YoutubeMusic.provider_name,
            publicId=db_track.album.core_album.public_id,
            url=f"/album/{db_track.album.core_album.public_id}",
            providerUrl=YoutubeMusicAccess.album_provider_url(youtube_id=db_track.album.youtube_id),
            name=db_track.album.title,
            artists=[],
            releaseDate=db_track.album.release_date,
            imageUrl=image_url,
            dominantColor=dominant_color,
        )

        response = YoutubeMusicTrackResponse(
            explicit=db_track.core_song.is_explicit,
            explicitSource=db_track.core_song.explicit_source,
            provider=YoutubeMusic.provider_name,
            publicId=public_id,
            providerUrl=f"https://music.youtube.com/watch?v={db_track.youtube_id}",
            name=db_track.title,
            duration_ms=db_track.duration_ms,
            trackNumber=db_track.track_number,
            discNumber=db_track.disc_number,
            imageUrl=image_url,
            audioUrl=audio_src,
            downloaded=is_downloaded,
            artists=artists_list,
            album=album_data,
            youtubeId=db_track.youtube_id,
            dominantColor=dominant_color,
        )

        return Result(code=ResultCode.OK, message="OK", result=response)

    @staticmethod
    async def _build_album_response(
        session: AsyncSession,
        db_album: "AlbumRow",
        public_id: str,
    ) -> Result[BaseAlbumWithSongsResponse]:
        # Build response from database only - no API call needed
        a_result_artists = await YoutubeMusicAccess.get_artists_from_album_async(
            session=session, album=db_album
        )
        artists_list: list[BaseArtistResponse] = []
        if a_result_artists.is_ok():
            for artist in a_result_artists.result():
                core_artist = artist.core_artist
                a_result_artist_image_url: Result[str] = await Image.get_internal_image_url_async(
                    image=artist.image
                )
                if a_result_artist_image_url.is_not_ok():
                    logger.error(
                        f"Error getting artist image URL. {a_result_artist_image_url.info()}"
                    )
                    return Result[BaseAlbumWithSongsResponse].from_result(a_result_artist_image_url)

                artists_list.append(
                    BaseArtistResponse(
                        provider=YoutubeMusic.provider_name,
                        publicId=core_artist.public_id,
                        url=f"/artist/{core_artist.public_id}",
                        providerUrl=YoutubeMusicAccess.artist_provider_url(
                            youtube_id=artist.youtube_id
                        ),
                        name=artist.name,
                        imageUrl=a_result_artist_image_url.result(),
                        dominantColor=artist.image.dominant_color,
                    )
                )

        a_result_tracks = await YoutubeMusicAccess.get_tracks_from_album_id_async(
            session=session, album_id=db_album.id
        )
        songs_list: list[YoutubeMusicTrackResponse] = []
        if a_result_tracks.is_ok():
            for track in a_result_tracks.result():
                core_track = track.core_song
                track_artists = await YoutubeMusicAccess.get_artists_from_track_async(
                    session=session, track=track
                )
                track_artists_list: list[BaseArtistResponse] = []
                if track_artists.is_ok():
                    for artist in track_artists.result():
                        core_artist = artist.core_artist
                        a_result_artist_image_url: Result[
                            str
                        ] = await Image.get_internal_image_url_async(image=artist.image)
                        if a_result_artist_image_url.is_not_ok():
                            logger.error(
                                f"Error getting artist image URL. "
                                f"{a_result_artist_image_url.info()}"
                            )
                            return Result[BaseAlbumWithSongsResponse].from_result(
                                a_result_artist_image_url
                            )

                        track_artists_list.append(
                            BaseArtistResponse(
                                provider=YoutubeMusic.provider_name,
                                publicId=core_artist.public_id,
                                url=f"/artist/{core_artist.public_id}",
                                providerUrl=YoutubeMusicAccess.artist_provider_url(
                                    youtube_id=artist.youtube_id
                                ),
                                name=artist.name,
                                imageUrl=a_result_artist_image_url.result(),
                                dominantColor=artist.image.dominant_color,
                            )
                        )

                a_result_track_image_url: Result[str] = await Image.get_internal_image_url_async(
                    image=track.image
                )
                if a_result_track_image_url.is_not_ok():
                    logger.error(
                        f"Error getting track image URL. {a_result_track_image_url.info()}"
                    )
                    return Result[BaseAlbumWithSongsResponse].from_result(a_result_track_image_url)

                image_url = a_result_track_image_url.result()
                track_dominant_color = track.image.dominant_color

                is_downloaded = track.storage_object is not None
                audio_src = Storage.get_public_url(track.storage_object) if is_downloaded else None

                songs_list.append(
                    YoutubeMusicTrackResponse(
                        explicit=track.core_song.is_explicit,
                        explicitSource=track.core_song.explicit_source,
                        provider=YoutubeMusic.provider_name,
                        publicId=core_track.public_id,
                        providerUrl=f"https://music.youtube.com/watch?v={track.youtube_id}",
                        name=track.title,
                        duration_ms=track.duration_ms,
                        trackNumber=track.track_number,
                        discNumber=track.disc_number,
                        imageUrl=image_url,
                        audioUrl=audio_src,
                        downloaded=is_downloaded,
                        artists=track_artists_list,
                        album=BaseAlbumWithoutSongsResponse(
                            provider=YoutubeMusic.provider_name,
                            publicId=public_id,
                            url=f"/album/{public_id}",
                            providerUrl=YoutubeMusicAccess.album_provider_url(
                                youtube_id=db_album.youtube_id
                            ),
                            name=db_album.title,
                            artists=artists_list,
                            releaseDate=db_album.release_date,
                            imageUrl=image_url,
                            dominantColor=track_dominant_color,
                        ),
                        youtubeId=track.youtube_id,
                        dominantColor=track_dominant_color,
                    )
                )

        a_result_image_url: Result[str] = await Image.get_internal_image_url_async(
            image=db_album.image
        )
        if a_result_image_url.is_not_ok():
            logger.error(f"Error getting album image URL. {a_result_image_url.info()}")
            return Result[BaseAlbumWithSongsResponse].from_result(a_result_image_url)

        image_url = a_result_image_url.result()
        dominant_color = db_album.image.dominant_color

        response = YoutubeMusicAlbumResponse(
            provider=YoutubeMusic.provider_name,
            publicId=public_id,
            url=f"/album/{public_id}",
            providerUrl=YoutubeMusicAccess.album_provider_url(youtube_id=db_album.youtube_id),
            name=db_album.title,
            imageUrl=image_url,
            dominantColor=dominant_color,
            artists=artists_list,
            releaseDate=db_album.release_date,
            year=db_album.year,
            songs=songs_list,
            youtubeId=db_album.youtube_id,
        )

        return Result(code=ResultCode.OK, message="OK", result=response)

    @staticmethod
    async def _build_artist_response(
        session: AsyncSession,
        db_artist: "ArtistRow",
        public_id: str,
    ) -> Result[BaseArtistResponse]:
        # Build response from database only - no API call needed
        a_result_tracks = await YoutubeMusicAccess.get_tracks_from_artist_id_async(
            session=session, artist_id=db_artist.id
        )
        top_songs: list[YoutubeMusicTrackResponse] = []
        if a_result_tracks.is_ok():
            for track in a_result_tracks.result():
                core_track = track.core_song
                track_artists = await YoutubeMusicAccess.get_artists_from_track_async(
                    session=session, track=track
                )
                track_artists_list: list[BaseArtistResponse] = []
                if track_artists.is_ok():
                    for artist in track_artists.result():
                        core_artist = artist.core_artist
                        a_result_artist_image_url: Result[
                            str
                        ] = await Image.get_internal_image_url_async(image=artist.image)
                        if a_result_artist_image_url.is_not_ok():
                            logger.error(
                                f"Error getting artist image URL. "
                                f"{a_result_artist_image_url.info()}"
                            )
                            return Result[BaseArtistResponse].from_result(a_result_artist_image_url)

                        track_artists_list.append(
                            BaseArtistResponse(
                                provider=YoutubeMusic.provider_name,
                                publicId=core_artist.public_id,
                                url=f"/artist/{core_artist.public_id}",
                                providerUrl=YoutubeMusicAccess.artist_provider_url(
                                    youtube_id=artist.youtube_id
                                ),
                                name=artist.name,
                                imageUrl=a_result_artist_image_url.result(),
                                dominantColor=artist.image.dominant_color,
                            )
                        )

                a_result_track_image_url: Result[str] = await Image.get_internal_image_url_async(
                    image=track.image
                )
                if a_result_track_image_url.is_not_ok():
                    logger.error(
                        f"Error getting track image URL. {a_result_track_image_url.info()}"
                    )
                    return Result[BaseArtistResponse].from_result(a_result_track_image_url)

                image_url = a_result_track_image_url.result()
                track_dominant_color = track.image.dominant_color

                album_public_id = track.album.core_album.public_id

                is_downloaded = track.storage_object is not None
                audio_src = Storage.get_public_url(track.storage_object) if is_downloaded else None

                top_songs.append(
                    YoutubeMusicTrackResponse(
                        explicit=track.core_song.is_explicit,
                        explicitSource=track.core_song.explicit_source,
                        provider=YoutubeMusic.provider_name,
                        publicId=core_track.public_id,
                        providerUrl=f"https://music.youtube.com/watch?v={track.youtube_id}",
                        name=track.title,
                        duration_ms=track.duration_ms,
                        trackNumber=track.track_number,
                        discNumber=track.disc_number,
                        imageUrl=image_url,
                        audioUrl=audio_src,
                        downloaded=is_downloaded,
                        artists=track_artists_list,
                        album=BaseAlbumWithoutSongsResponse(
                            provider=YoutubeMusic.provider_name,
                            publicId=album_public_id,
                            url=f"/album/{album_public_id}",
                            providerUrl=(
                                YoutubeMusicAccess.album_provider_url(
                                    youtube_id=track.album.youtube_id
                                )
                            ),
                            name=track.album.title,
                            artists=[],
                            releaseDate=(track.album.release_date),
                            imageUrl=image_url,
                            dominantColor=track_dominant_color,
                        ),
                        youtubeId=track.youtube_id,
                        dominantColor=track_dominant_color,
                    )
                )

        # Artists known only by name borrow track artwork; it is not a portrait.
        image_url: str = ""
        if db_artist.youtube_id is not None:
            a_result_artist_image_url: Result[str] = await Image.get_internal_image_url_async(
                image=db_artist.image
            )
            if a_result_artist_image_url.is_not_ok():
                logger.error(f"Error getting artist image URL. {a_result_artist_image_url.info()}")
                return Result[BaseArtistResponse].from_result(a_result_artist_image_url)
            image_url = a_result_artist_image_url.result()

        dominant_color = db_artist.image.dominant_color

        response = YoutubeMusicArtistResponse(
            provider=YoutubeMusic.provider_name,
            publicId=public_id,
            url=f"/artist/{public_id}",
            providerUrl=YoutubeMusicAccess.artist_provider_url(youtube_id=db_artist.youtube_id),
            name=db_artist.name,
            imageUrl=image_url,
            dominantColor=dominant_color,
            topSongs=top_songs,
            albums=[],
            youtubeId=db_artist.youtube_id,
        )

        return Result(code=ResultCode.OK, message="OK", result=response)


youtube_music = YoutubeMusic()
