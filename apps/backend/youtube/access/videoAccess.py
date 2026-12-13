from logging import Logger

from sqlalchemy import Result as DBResult
from sqlalchemy import Select, and_, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from core.access.coreVideoAccess import CoreVideoAccess
from core.access.db.ormModels.media import CoreMediaRow
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result, ResultCode
from youtube.access.db.ormModels.video import VideoRow

logger: Logger = getLogger(__name__)


class VideoAccess:
    @staticmethod
    @safe_async
    async def update_video_path_async(
        session: AsyncSession, video_id: int, storage_object_id: int
    ) -> ResultCode:

        video: VideoRow | None = await session.get(entity=VideoRow, ident=video_id)

        if not video:
            logger.error(f"Video with id {video_id} not found.")
            return ResultCode(
                code=ResultCode.NOT_FOUND,
                message=f"Video with id {video_id} not found.",
            )

        video.storage_object_id = storage_object_id
        core_result = await CoreVideoAccess.set_video_file_async(
            session=session, video_id=video_id, storage_object_id=storage_object_id
        )
        if core_result.is_not_ok():
            logger.error(f"Failed to record the video file in core. {core_result.info()}")
            return core_result

        await session.flush()

        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    @safe_async
    async def update_video_real_duration_async(
        session: AsyncSession, video_id: int, real_duration_ms: int | None
    ) -> ResultCode:

        video: VideoRow | None = await session.get(entity=VideoRow, ident=video_id)

        if not video:
            logger.error(f"Video with id {video_id} not found.")
            return ResultCode(
                code=ResultCode.NOT_FOUND,
                message=f"Video with id {video_id} not found.",
            )

        video.real_duration_ms = real_duration_ms
        if real_duration_ms is not None:
            core_result = await CoreVideoAccess.set_video_real_duration_async(
                session=session, video_id=video_id, real_duration_ms=real_duration_ms
            )
            if core_result.is_not_ok():
                logger.error(f"Failed to record the video duration in core. {core_result.info()}")
                return core_result

        await session.flush()

        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    @safe_async
    async def clear_video_paths_async(session: AsyncSession, video_id: int) -> ResultCode:

        video: VideoRow | None = await session.get(entity=VideoRow, ident=video_id)

        if not video:
            logger.error(f"Video with id {video_id} not found.")
            return ResultCode(
                code=ResultCode.NOT_FOUND,
                message=f"Video with id {video_id} not found.",
            )

        video.storage_object_id = None
        core_result = await CoreVideoAccess.set_video_file_async(
            session=session, video_id=video_id, storage_object_id=None
        )
        if core_result.is_not_ok():
            logger.error(f"Failed to clear the video file in core. {core_result.info()}")
            return core_result

        await session.flush()
        await session.commit()

        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    @safe_async
    async def get_video_from_public_id_async(
        session: AsyncSession, public_id: str
    ) -> Result[VideoRow]:
        stmt: Select[tuple[VideoRow]] = (
            select(VideoRow)
            .join(
                CoreMediaRow,
                and_(
                    CoreMediaRow.id == VideoRow.id,
                    CoreMediaRow.media_type_key == MediaTypeEnum.VIDEO.value,
                ),
            )
            .where(CoreMediaRow.public_id == public_id)
        )
        result: DBResult[tuple[VideoRow]] = await session.execute(stmt)
        video: VideoRow | None = result.scalar_one_or_none()

        if not video:
            logger.error(f"Video with public id {public_id} not found.")
            return Result(
                code=ResultCode.NOT_FOUND,
                message=f"Video with public id {public_id} not found.",
            )

        return Result(code=ResultCode.OK, message="OK", result=video)

    @staticmethod
    @safe_async
    async def get_all_videos_async(
        session: AsyncSession,
    ) -> Result[list[VideoRow]]:
        stmt: Select[tuple[VideoRow]] = select(VideoRow)
        result: DBResult[tuple[VideoRow]] = await session.execute(stmt)
        videos: list[VideoRow] = list(result.scalars().all())

        return Result(code=ResultCode.OK, message="OK", result=videos)

    @staticmethod
    @safe_async
    async def clear_files_async(session: AsyncSession, video_ids: list[int]) -> Result[bool]:
        """Forget the provider's own file reference after core cleared the files."""
        await session.execute(
            update(VideoRow).where(VideoRow.id.in_(video_ids)).values(storage_object_id=None)
        )
        return Result(code=ResultCode.OK, message="OK", result=True)
