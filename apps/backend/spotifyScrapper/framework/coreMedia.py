"""Explicitly publish this provider's basic media through the core framework."""

from sqlalchemy.ext.asyncio import AsyncSession

from core.framework.media.writer import MediaWriter
from logger import getLogger
from result import Result
from spotifyScrapper.access.mediaDataAccess import MediaDataAccess

logger = getLogger(__name__)


async def update_core_async(
    session: AsyncSession, media_ids: list[int] | None = None, public_ids: list[str] | None = None
) -> Result[bool]:
    data = await MediaDataAccess.get_async(
        session=session, media_ids=media_ids, public_ids=public_ids
    )
    if data.is_not_ok():
        logger.error("Cannot read basic provider media: %s", data.info())
        return Result[bool].from_result(data)
    return await MediaWriter.save_async(session=session, data=data.result())
