"""Framework entry point for shared provider metadata reviews."""

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.providerMetadataReviewAccess import ProviderMetadataReviewAccess
from core.models.metadataReviewTables import MetadataReviewTables
from result import Result


class MetadataReviews:
    @staticmethod
    async def apply_async(
        session: AsyncSession, public_id: str, changes: dict[str, str], tables: MetadataReviewTables
    ) -> Result[bool]:
        return await ProviderMetadataReviewAccess.apply_async(
            session=session, public_id=public_id, changes=changes, tables=tables
        )
