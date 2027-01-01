from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import Select

from core.access.db.ormModels.provider import ProviderRow
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class ProviderAccess:
    @staticmethod
    async def get_providers(session: AsyncSession) -> Result[list[ProviderRow]]:
        try:
            stmt: Select[tuple[ProviderRow]] = select(ProviderRow)
            result = await session.execute(stmt)
            rows: list[ProviderRow] = list(result.scalars().all())

            return Result(code=ResultCode.OK, message="OK", result=rows)

        except Exception as e:
            logger.error(f"Error getting providers: {e}")
            return Result(code=ResultCode.GENERAL_ERROR, message="Error getting providers")

    @staticmethod
    async def add_provider(
        session: AsyncSession, name: str, module: str, disabled: bool = False
    ) -> Result[ProviderRow]:
        """Register a provider, or return it when another process was faster."""
        try:
            await session.execute(
                insert(ProviderRow)
                .values(name=name, module=module, disabled=disabled)
                .on_conflict_do_nothing()
            )
            await session.commit()
            provider = (
                await session.execute(select(ProviderRow).where(ProviderRow.module == module))
            ).scalar_one()

            return Result(code=ResultCode.OK, message="OK", result=provider)
        except Exception as e:
            logger.error(f"Unable to add provider: {e}")
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message="Unable to add new provider to database.",
            )

    @staticmethod
    async def set_provider_disabled(
        session: AsyncSession, provider_id: int, disabled: bool
    ) -> Result[ProviderRow]:
        try:
            stmt = (
                update(ProviderRow).where(ProviderRow.id == provider_id).values(disabled=disabled)
            )
            await session.execute(stmt)
            await session.commit()

            stmt = select(ProviderRow).where(ProviderRow.id == provider_id)
            result = await session.execute(stmt)
            provider = result.scalar_one_or_none()

            if provider is None:
                return Result(code=ResultCode.NOT_FOUND, message="Provider not found")

            return Result(code=ResultCode.OK, message="OK", result=provider)
        except Exception as e:
            logger.error(f"Unable to update provider: {e}")
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message="Unable to update provider in database.",
            )
