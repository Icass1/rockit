from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import lazyload, undefer

from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.user import UserRow
from core.access.db.ormModels.user_library_media import UserLibraryMediaRow
from core.utils.safeAsyncCall import safe_async
from result import Result, ResultCode


class LibraryOrganizationAccess:
    @staticmethod
    @safe_async
    async def get_state(session: AsyncSession, user_id: int) -> Result[dict[str, object]]:
        state = await session.scalar(
            select(UserRow.library_organization).where(UserRow.id == user_id)
        )
        if state is None:
            return Result(code=ResultCode.NOT_FOUND, message="User not found")
        return Result[dict[str, object]].ok(result=state)

    @staticmethod
    @safe_async
    async def lock_user(session: AsyncSession, user_id: int) -> Result[UserRow]:
        user = await session.scalar(
            select(UserRow)
            .where(UserRow.id == user_id)
            .options(lazyload("*"), undefer(UserRow.library_organization))
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if user is None:
            return Result(code=ResultCode.NOT_FOUND, message="User not found")
        return Result[UserRow].ok(result=user)

    @staticmethod
    @safe_async
    async def get_saved_ids(
        session: AsyncSession, user_id: int, candidates: set[str]
    ) -> Result[set[str]]:
        ids = await session.scalars(
            select(CoreMediaRow.public_id)
            .join(UserLibraryMediaRow, UserLibraryMediaRow.media_id == CoreMediaRow.id)
            .where(UserLibraryMediaRow.user_id == user_id, CoreMediaRow.public_id.in_(candidates))
        )
        return Result[set[str]].ok(result=set(ids))
