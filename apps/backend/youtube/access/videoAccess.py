from logging import Logger

from sqlalchemy import Result as DBResult
from sqlalchemy import Select, and_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from core.access.db.ormModels.media import CoreMediaRow
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result, ResultCode
from youtube.access.coreMediaAccess import CoreMediaAccess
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

        await session.flush()
        core_update = await CoreMediaAccess.update_async(session=session, media_ids=[video_id])
        if core_update.is_not_ok():
            logger.error("Cannot update core media: %s", core_update.info())
            return ResultCode(code=core_update.code(), message=core_update.message())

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

        await session.flush()
        core_update = await CoreMediaAccess.update_async(session=session, media_ids=[video_id])
        if core_update.is_not_ok():
            logger.error("Cannot update core media: %s", core_update.info())
            return ResultCode(code=core_update.code(), message=core_update.message())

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

        await session.flush()
        core_update = await CoreMediaAccess.update_async(session=session, media_ids=[video_id])
        if core_update.is_not_ok():
            logger.error("Cannot update core media: %s", core_update.info())
            return ResultCode(code=core_update.code(), message=core_update.message())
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
