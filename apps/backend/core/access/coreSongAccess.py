from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.song import CoreSongRow
from core.access.db.ormModels.song_artist import CoreSongArtistRow
from core.access.mediaAccess import MediaAccess
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class CoreSongAccess:
    @staticmethod
    @safe_async
    async def create_song_async(
        session: AsyncSession,
        provider_id: int,
        provider_url: str,
        name: str,
        album_id: int | None,
        duration_ms: int,
        disc_number: int,
        track_number: int,
        image_id: int | None,
        artist_ids: list[int],
        is_explicit: bool | None = None,
        explicit_source: str | None = None,
        storage_object_id: int | None = None,
        isrc: str | None = None,
    ) -> Result[CoreSongRow]:
        """Create a song in core with its first values from the source. The album and the
        artists must already exist in core; the artist order is kept. Uploads pass their
        file; downloaded songs record it later with set_song_file_async."""
        media_result = await MediaAccess.create_media_async(
            session=session,
            provider_id=provider_id,
            media_type=MediaTypeEnum.SONG,
            provider_url=provider_url,
            is_explicit=is_explicit,
            explicit_source=explicit_source,
        )
        if media_result.is_not_ok():
            logger.error(f"Failed to create the core media of a song. {media_result.info()}")
            return Result(code=media_result.code(), message=media_result.message())

        song = CoreSongRow(
            id=media_result.result().id,
            name=name,
            album_id=album_id,
            duration_ms=duration_ms,
            disc_number=disc_number,
            track_number=track_number,
            image_id=image_id,
            storage_object_id=storage_object_id,
            isrc=isrc,
        )
        session.add(song)
        await session.flush()
        session.add_all(
            [
                CoreSongArtistRow(song_id=song.id, artist_id=artist_id, position=position)
                for position, artist_id in enumerate(dict.fromkeys(artist_ids))
            ]
        )
        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=song)

    @staticmethod
    @safe_async
    async def set_song_file_async(
        session: AsyncSession, song_id: int, storage_object_id: int | None
    ) -> ResultCode:
        """Record the downloaded audio file of a song, or clear it when it was removed."""
        await session.execute(
            update(CoreSongRow)
            .where(CoreSongRow.id == song_id)
            .values(storage_object_id=storage_object_id)
        )
        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    @safe_async
    async def set_song_real_duration_async(
        session: AsyncSession, song_id: int, real_duration_ms: int
    ) -> ResultCode:
        """Record the duration measured from the downloaded audio file."""
        await session.execute(
            update(CoreSongRow)
            .where(CoreSongRow.id == song_id)
            .values(real_duration_ms=real_duration_ms)
        )
        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    @safe_async
    async def get_album_song_ids_async(session: AsyncSession, album_id: int) -> Result[list[int]]:
        """Ids of the album's songs in disc and track order."""
        rows = await session.execute(
            select(CoreSongRow.id)
            .where(CoreSongRow.album_id == album_id)
            .order_by(CoreSongRow.disc_number, CoreSongRow.track_number, CoreSongRow.id)
        )
        return Result(code=ResultCode.OK, message="OK", result=list(rows.scalars()))

    @staticmethod
    @safe_async
    async def set_song_artists_async(
        session: AsyncSession, song_id: int, artist_ids: list[int]
    ) -> Result[bool]:
        """Replace the song's credits in core, in the given order."""
        await session.execute(delete(CoreSongArtistRow).where(CoreSongArtistRow.song_id == song_id))
        session.add_all(
            [
                CoreSongArtistRow(song_id=song_id, artist_id=artist_id, position=position)
                for position, artist_id in enumerate(dict.fromkeys(artist_ids))
            ]
        )
        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=True)
