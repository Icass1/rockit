from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from core.access.coreSongAccess import CoreSongAccess
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result, ResultCode
from spotifyScrapper.access.db.ormModels.track import TrackRow

logger = getLogger(__name__)


class TrackAccess:
    @staticmethod
    async def get_track_by_spotify_id_async(
        session: AsyncSession,
        spotify_id: str,
    ) -> Result[TrackRow]:
        try:
            stmt = select(TrackRow).where(TrackRow.spotify_id == spotify_id)
            result = await session.execute(stmt)
            track: TrackRow | None = result.scalar_one_or_none()

            if not track:
                logger.error(f"Track with spotify_id {spotify_id} not found.")
                return Result(
                    code=ResultCode.NOT_FOUND,
                    message="Track not found.",
                    result=None,
                )

            session.expunge(track)
            return Result(code=ResultCode.OK, message="OK", result=track)

        except Exception as e:
            logger.error(f"Failed to get track by spotify_id: {e}")
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to get track: {e}",
                result=None,
            )

    @staticmethod
    async def get_track_by_id_async(
        session: AsyncSession,
        track_id: int,
    ) -> Result[TrackRow]:
        try:
            stmt = (
                select(TrackRow)
                .where(TrackRow.id == track_id)
                .options(selectinload(TrackRow.album))
            )
            result = await session.execute(stmt)
            track: TrackRow | None = result.scalar_one_or_none()

            if not track:
                logger.error(f"Track with id {track_id} not found.")
                return Result(
                    code=ResultCode.NOT_FOUND,
                    message="Track not found.",
                    result=None,
                )

            session.expunge(track)
            return Result(code=ResultCode.OK, message="OK", result=track)

        except Exception as e:
            logger.error(f"Failed to get track by id: {e}")
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to get track: {e}",
                result=None,
            )

    @staticmethod
    async def clear_track_path_async(
        session: AsyncSession,
        track_id: int,
    ) -> ResultCode:
        """Set the track's path to None so it can be re-downloaded."""

        try:
            stmt = select(TrackRow).where(TrackRow.id == track_id)
            result = await session.execute(stmt)
            track: TrackRow | None = result.scalar_one_or_none()

            if not track:
                logger.error(f"Track with id {track_id} not found.")
                return ResultCode(code=ResultCode.NOT_FOUND, message="Track not found.")

            track.storage_object_id = None
            core_result = await CoreSongAccess.set_song_file_async(
                session=session, song_id=track_id, storage_object_id=None
            )
            if core_result.is_not_ok():
                logger.error(f"Failed to clear the song file in core. {core_result.info()}")
                return core_result

            await session.commit()

            await session.refresh(track)
            session.expunge(track)

            return ResultCode(code=ResultCode.OK, message="Track path cleared.")

        except Exception as e:
            logger.error(f"Failed to clear track path: {e}")
            return ResultCode(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to clear track path: {e}",
            )

    @staticmethod
    @safe_async
    async def update_track_path_async(
        session: AsyncSession,
        track_id: int,
        storage_object_id: int | None,
        download_url: str | None,
    ) -> ResultCode:
        """Flush download metadata; the caller owns the transaction."""
        stmt = select(TrackRow).where(TrackRow.id == track_id)
        result = await session.execute(stmt)
        track: TrackRow | None = result.scalar_one_or_none()

        if not track:
            logger.error(f"Track with id {track_id} not found.")
            return ResultCode(code=ResultCode.NOT_FOUND, message="Track not found.")

        track.storage_object_id = storage_object_id
        track.download_url = download_url
        core_result = await CoreSongAccess.set_song_file_async(
            session=session, song_id=track_id, storage_object_id=storage_object_id
        )
        if core_result.is_not_ok():
            logger.error(f"Failed to record the song file in core. {core_result.info()}")
            return core_result

        await session.flush()

        return ResultCode(code=ResultCode.OK, message="Track updated.")

    @staticmethod
    @safe_async
    async def update_track_real_duration_async(
        session: AsyncSession,
        track_id: int,
        real_duration_ms: int,
    ) -> ResultCode:
        """Flush download metadata; the caller owns the transaction."""
        stmt = select(TrackRow).where(TrackRow.id == track_id)
        result = await session.execute(stmt)
        track: TrackRow | None = result.scalar_one_or_none()

        if not track:
            logger.error(f"Track with id {track_id} not found.")
            return ResultCode(code=ResultCode.NOT_FOUND, message="Track not found.")

        track.real_duration_ms = real_duration_ms
        core_result = await CoreSongAccess.set_song_real_duration_async(
            session=session, song_id=track_id, real_duration_ms=real_duration_ms
        )
        if core_result.is_not_ok():
            logger.error(f"Failed to record the song duration in core. {core_result.info()}")
            return core_result

        await session.flush()

        logger.info(f"Updated real_duration_ms for track {track_id}: {real_duration_ms}ms")
        return ResultCode(code=ResultCode.OK, message="Track real duration updated.")

    @staticmethod
    @safe_async
    async def clear_files_async(session: AsyncSession, track_ids: list[int]) -> Result[bool]:
        """Forget the provider's own file reference after core cleared the files."""
        await session.execute(
            update(TrackRow).where(TrackRow.id.in_(track_ids)).values(storage_object_id=None)
        )
        return Result(code=ResultCode.OK, message="OK", result=True)
