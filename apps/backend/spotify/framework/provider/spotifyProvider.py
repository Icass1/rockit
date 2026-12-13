import re
from logging import Logger

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.enumAccess import EnumAccess
from core.access.storedFiles import audio_identity_async
from core.framework.audio.silence import request_bounds
from core.framework.downloader.baseDownload import BaseDownload
from core.framework.models.localSong import LocalSong
from core.framework.models.urlPattern import UrlPattern
from core.framework.objectFiles import ObjectFiles
from core.framework.provider.baseMediaProvider import BaseMediaProvider
from core.responses.artistPageResponse import ArtistCatalogResponse
from core.responses.audioBoundsResponse import AudioBoundsResponse
from logger import getLogger
from result import Result, ResultCode
from spotify.access.artistCatalogAccess import ArtistCatalogAccess
from spotify.access.db.ormEnums.copyrightTypeEnum import CopyrightTypeEnumRow
from spotify.access.db.ormModels.track import TrackRow
from spotify.access.spotifyAccess import SpotifyAccess
from spotify.access.trackAccess import TrackAccess
from spotify.enums.copyrightTypeEnum import CopyrightTypeEnum
from spotify.framework.download.spotifyDownload import SpotifyDownload
from spotify.framework.spotify import Spotify

logger: Logger = getLogger(__name__)

SPOTIFY_URL_PATTERNS: list[UrlPattern] = [
    UrlPattern(
        pattern=re.compile(r"https?://open\.spotify\.com/track/([a-zA-Z0-9]+)"),
        path_template="/spotify/track/{}",
    ),
    UrlPattern(
        pattern=re.compile(r"https?://open\.spotify\.com/album/([a-zA-Z0-9]+)"),
        path_template="/spotify/album/{}",
    ),
    UrlPattern(
        pattern=re.compile(r"https?://open\.spotify\.com/artist/([a-zA-Z0-9]+)"),
        path_template="/spotify/artist/{}",
    ),
    UrlPattern(
        pattern=re.compile(r"https?://open\.spotify\.com/playlist/([a-zA-Z0-9]+)"),
        path_template="/spotify/playlist/{}",
    ),
]


class SpotifyProvider(BaseMediaProvider):
    async def get_content_rating_evidence_async(
        self, session: AsyncSession, public_ids: list[str], allow_remote: bool = False
    ) -> Result[dict[str, bool | None]]:
        from spotify.framework.spotifyApi import spotify_api
        from spotify.framework.spotifyCache import SpotifyCache

        mapping = await SpotifyAccess.get_tracks_spotify_id_from_public_ids_async(
            session=session, public_ids=public_ids
        )
        if mapping.is_not_ok():
            logger.warning("Rating identities unavailable: %s", mapping.info())
            return Result(code=mapping.code(), message=mapping.message())
        ids = list(dict.fromkeys(mapping.result().values()))
        raw = (
            await spotify_api.get_tracks_async(session=session, ids=ids)
            if allow_remote
            else await SpotifyCache.get_tracks_async(session=session, ids=ids)
        )
        if raw.is_not_ok():
            logger.warning("Rating metadata unavailable: %s", raw.info())
            return Result(code=raw.code(), message=raw.message())
        # The API's false means either not flagged or unknown, never confirmed clean.
        flags = {track.id: True if track.explicit is True else None for track in raw.result()}
        return Result(
            code=ResultCode.OK,
            message="OK",
            result={
                public_id: flags.get(external_id)
                for public_id, external_id in mapping.result().items()
            },
        )

    async def find_local_songs_async(
        self, session: AsyncSession, titles: list[str]
    ) -> Result[list[LocalSong]]:
        """Resolve local recordings regardless of this provider's remote health."""
        return await SpotifyAccess.find_local_songs_async(session=session, titles=titles)

    async def get_audio_identity_async(self, session: AsyncSession, media_id: int) -> Result[str]:
        """Expose only the hash of the local object's recorded revision."""
        return await audio_identity_async(
            session=session, table=TrackRow.__table__, media_id=media_id
        )

    async def get_audio_bounds_async(
        self, session: AsyncSession, media_id: int
    ) -> Result[AudioBoundsResponse]:
        """Resolve provider-owned downloaded audio for optional boundary analysis."""
        result = await TrackAccess.get_track_by_id_async(session=session, track_id=media_id)
        if result.is_not_ok():
            logger.error(f"Could not resolve audio source. {result.info()}")
            return Result(code=result.code(), message=result.message())
        storage_object = result.result().storage_object
        bounds = await request_bounds(path=storage_object.key if storage_object else None)
        return Result(code=ResultCode.OK, message="OK", result=bounds)

    async def get_artist_catalog_async(
        self, session: AsyncSession, name: str, public_id: str | None = None
    ) -> Result[ArtistCatalogResponse]:
        """Expose this provider's indexed artist catalog to Core."""
        return await ArtistCatalogAccess.get_async(session=session, name=name, public_id=public_id)

    def download_cooldown_remaining(self) -> float:
        from youtube.framework.youtubeGate import youtube_gate

        return youtube_gate.cooldown_remaining()

    async def check_health_async(self) -> ResultCode:
        """Check the downloader used by this provider even if its source is disabled."""
        from youtube.framework.potProvider import PotProvider

        health = await PotProvider.check_health_async(max_age_seconds=30.0)
        return ResultCode(code=health.code(), message=health.message())

    def can_manage_downloads(self) -> bool:
        return True

    async def clear_files_async(self, session: AsyncSession, media_ids: list[int]) -> Result[bool]:
        return await TrackAccess.clear_files_async(session=session, track_ids=media_ids)

    def __init__(self) -> None:
        super().__init__()

    def set_info(self, provider_id: int, provider_name: str) -> None:
        Spotify.provider_name = provider_name
        Spotify.provider = self

        self._id = provider_id
        self._name = provider_name

    async def async_init(self, session: AsyncSession) -> None:
        await self.add_enum_contents(session=session)

    async def add_enum_contents(self, session: AsyncSession) -> None:
        """Populate provider-owned enum tables in the database."""

        await EnumAccess.check_enum_contents_async(
            session=session, enum_class=CopyrightTypeEnum, table=CopyrightTypeEnumRow
        )

    async def start_download_async(
        self,
        session: AsyncSession,
        public_id: str,
        download_id: int,
        download_group_id: int,
        user_id: int,
    ) -> Result[BaseDownload]:
        """Create a SpotifyDownload for the given track public_id."""

        a_result_mapping = await Spotify.get_tracks_spotify_id_from_public_ids_async(
            session=session, public_ids=[public_id]
        )
        if a_result_mapping.is_not_ok():
            logger.error(f"Error resolving public_id. {a_result_mapping.info()}")
            return Result(code=a_result_mapping.code(), message=a_result_mapping.message())

        mapping = a_result_mapping.result()
        spotify_id = mapping.get(public_id)
        if not spotify_id:
            return Result(code=ResultCode.NOT_FOUND, message="Track not found")

        a_result_tracks = await Spotify.get_tracks_from_db(
            session=session, spotify_ids=[spotify_id]
        )
        if a_result_tracks.is_not_ok() or not a_result_tracks.result():
            logger.error(f"Error getting track for download. {a_result_tracks.info()}")
            return Result(code=a_result_tracks.code(), message=a_result_tracks.message())

        track = a_result_tracks.result()[0]
        return Result(
            code=ResultCode.OK,
            message="OK",
            result=SpotifyDownload(
                public_id=public_id,
                download_id=download_id,
                download_group_id=download_group_id,
                user_id=user_id,
                track_spotify_id=track.id,
                download_url=track.download_url,
            ),
        )

    async def get_media_duration_ms_async(
        self, session: AsyncSession, public_id: str
    ) -> Result[int]:
        """Get the duration of a Spotify track in milliseconds."""

        a_result_mapping = await Spotify.get_tracks_spotify_id_from_public_ids_async(
            session=session, public_ids=[public_id]
        )
        if a_result_mapping.is_not_ok():
            return Result(code=a_result_mapping.code(), message=a_result_mapping.message())

        mapping = a_result_mapping.result()
        spotify_id = mapping.get(public_id)
        if not spotify_id:
            return Result(code=ResultCode.NOT_FOUND, message="Track not found")

        a_result_tracks = await Spotify.get_tracks_from_db(
            session=session, spotify_ids=[spotify_id]
        )
        if a_result_tracks.is_not_ok() or not a_result_tracks.result():
            return Result(code=a_result_tracks.code(), message=a_result_tracks.message())

        duration_ms = a_result_tracks.result()[0].duration_ms or 0
        return Result(code=ResultCode.OK, message="OK", result=duration_ms)

    async def delete_media_async(self, session: AsyncSession, public_id: str) -> ResultCode:
        """Remove the media file for a Spotify track and reset its path in the database."""

        a_result_mapping = await Spotify.get_tracks_spotify_id_from_public_ids_async(
            session=session, public_ids=[public_id]
        )
        if a_result_mapping.is_not_ok():
            logger.error(f"Error resolving public_id. {a_result_mapping.info()}")
            return ResultCode(code=a_result_mapping.code(), message=a_result_mapping.message())

        mapping = a_result_mapping.result()
        spotify_id = mapping.get(public_id)
        if not spotify_id:
            logger.error(f"No spotify_id found for public_id {public_id}")
            return ResultCode(code=ResultCode.NOT_FOUND, message="Track not found")

        a_result_tracks = await Spotify.get_tracks_from_db(
            session=session, spotify_ids=[spotify_id]
        )
        if a_result_tracks.is_not_ok() or not a_result_tracks.result():
            logger.error(f"Error getting track from DB. {a_result_tracks.info()}")
            return ResultCode(code=a_result_tracks.code(), message=a_result_tracks.message())

        track = a_result_tracks.result()[0]

        if track.storage_object:
            full_path: str = track.storage_object.key
            await ObjectFiles.archive_async(full_path)

        a_result_clear = await TrackAccess.clear_track_path_async(
            session=session, track_id=track.id
        )
        if a_result_clear.is_not_ok():
            logger.error(f"Error clearing track path. {a_result_clear.info()}")
            return ResultCode(code=a_result_clear.code(), message=a_result_clear.message())

        return ResultCode(code=ResultCode.OK, message="OK")


provider = SpotifyProvider()
name = "Spotify"
