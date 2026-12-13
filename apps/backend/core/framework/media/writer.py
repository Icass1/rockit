"""Framework boundary for explicitly updating basic core media."""

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.mediaWriteAccess import MediaWriteAccess
from core.models.mediaWriteData import MediaWriteData
from logger import getLogger
from result import Result

logger = getLogger(__name__)


class MediaWriter:
    @staticmethod
    async def save_async(session: AsyncSession, data: MediaWriteData) -> Result[bool]:
        updated = await MediaWriteAccess.save_async(session=session, data=data)
        if updated.is_not_ok():
            logger.error("Cannot update basic core media: %s", updated.info())
        return updated
