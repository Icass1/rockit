from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.storageObject import StorageObjectRow
from core.access.db.ormModels.video import CoreVideoRow
from core.access.db.ormModels.video_artist import CoreVideoArtistRow
from core.access.mediaAccess import MediaAccess
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class CoreVideoAccess:
    @staticmethod
    @safe_async
    async def create_video_async(
        session: AsyncSession,
        provider_id: int,
        provider_url: str,
        name: str,
        duration_ms: int | None,
        aspect_ratio: float,
        image_id: int | None,
        artist_ids: list[int],
        storage_object_id: int | None = None,
    ) -> Result[CoreVideoRow]:
        """Create a video in core with its first values from the source. The artists must
        already exist in core; their order is kept. Uploads pass their file; downloaded
        videos record it later with set_video_file_async."""
        media_result = await MediaAccess.create_media_async(
            session=session,
            provider_id=provider_id,
            media_type=MediaTypeEnum.VIDEO,
            provider_url=provider_url,
        )
        if media_result.is_not_ok():
            logger.error(f"Failed to create the core media of a video. {media_result.info()}")
            return Result(code=media_result.code(), message=media_result.message())

        video = CoreVideoRow(
            id=media_result.result().id,
            name=name,
            duration_ms=duration_ms,
            aspect_ratio=aspect_ratio,
            image_id=image_id,
            storage_object_id=storage_object_id,
        )
        session.add(video)
        await session.flush()
        session.add_all(
            [
                CoreVideoArtistRow(video_id=video.id, artist_id=artist_id, position=position)
                for position, artist_id in enumerate(dict.fromkeys(artist_ids))
            ]
        )
        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=video)

    @staticmethod
    @safe_async
    async def set_video_file_async(
        session: AsyncSession, video_id: int, storage_object_id: int | None
    ) -> ResultCode:
        """Record the downloaded file of a video, or clear it when it was removed."""
        await session.execute(
            update(CoreVideoRow)
            .where(CoreVideoRow.id == video_id)
            .values(storage_object_id=storage_object_id)
        )
        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    @safe_async
    async def get_aspect_ratio_async(session: AsyncSession, video_id: int) -> Result[float]:
        """Return the displayed width / height of a video."""
        aspect_ratio = await session.scalar(
            select(CoreVideoRow.aspect_ratio).where(CoreVideoRow.id == video_id)
        )
        if aspect_ratio is None:
            logger.error(f"Video {video_id} does not exist in core")
            return Result(code=ResultCode.NOT_FOUND, message="Video not found")
        return Result(code=ResultCode.OK, message="OK", result=aspect_ratio)

    @staticmethod
    @safe_async
    async def get_video_files_async(
        session: AsyncSession,
    ) -> Result[list[tuple[int, StorageObjectRow | None]]]:
        """Return every video id with its stored file, or None when it has none."""
        rows = await session.execute(
            select(CoreVideoRow.id, StorageObjectRow)
            .outerjoin(StorageObjectRow, StorageObjectRow.id == CoreVideoRow.storage_object_id)
            .order_by(CoreVideoRow.id)
        )
        return Result(
            code=ResultCode.OK, message="OK", result=[(row[0], row[1]) for row in rows.all()]
        )

    @staticmethod
    @safe_async
    async def set_aspect_ratios_async(
        session: AsyncSession, aspect_ratios: dict[int, float]
    ) -> ResultCode:
        """Record the displayed width / height of videos, by video id."""
        if aspect_ratios:
            await session.execute(
                update(CoreVideoRow),
                [
                    {"id": video_id, "aspect_ratio": aspect_ratio}
                    for video_id, aspect_ratio in aspect_ratios.items()
                ],
            )
        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    @safe_async
    async def set_video_real_duration_async(
        session: AsyncSession, video_id: int, real_duration_ms: int
    ) -> ResultCode:
        """Record the duration measured from the downloaded video file."""
        await session.execute(
            update(CoreVideoRow)
            .where(CoreVideoRow.id == video_id)
            .values(real_duration_ms=real_duration_ms)
        )
        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    @safe_async
    async def set_video_artists_async(
        session: AsyncSession, video_id: int, artist_ids: list[int]
    ) -> Result[bool]:
        """Replace the video's credits in core, in the given order."""
        await session.execute(
            delete(CoreVideoArtistRow).where(CoreVideoArtistRow.video_id == video_id)
        )
        session.add_all(
            [
                CoreVideoArtistRow(video_id=video_id, artist_id=artist_id, position=position)
                for position, artist_id in enumerate(dict.fromkeys(artist_ids))
            ]
        )
        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=True)
