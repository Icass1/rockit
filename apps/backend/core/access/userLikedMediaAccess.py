from logging import Logger

from sqlalchemy import Result as DBResult
from sqlalchemy import Select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.user_liked_media import UserLikedMediaRow
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result, ResultCode

logger: Logger = getLogger(__name__)


class UserLikedMediaAccess:
    @staticmethod
    @safe_async
    async def get_user_liked_media_public_ids_async(
        session: AsyncSession, user_id: int, limit: int | None = None
    ) -> Result[list[str]]:
        """Read liked IDs, optionally limiting profile seed work in the database."""
        stmt: Select[tuple[str]] = (
            select(CoreMediaRow.public_id)
            .join(UserLikedMediaRow, UserLikedMediaRow.media_id == CoreMediaRow.id)
            .where(UserLikedMediaRow.user_id == user_id)
            .order_by(UserLikedMediaRow.date_added.desc())
        )
        if limit is not None:
            stmt = stmt.limit(limit)
        result: DBResult[tuple[str]] = await session.execute(statement=stmt)
        public_ids: list[str] = list(result.scalars().all())
        return Result(code=ResultCode.OK, message="OK", result=public_ids)
