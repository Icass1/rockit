"""Pending core catalog rebuild requests."""

from sqlalchemy import delete, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.catalog_rebuild_request import CoreCatalogRebuildRequestRow
from core.utils.safeAsyncCall import safe_async
from result import Result

_CATALOG_TABLES = (
    "core.media_summary, core.album, core.song, core.video, core.playlist, core.artist, "
    "core.media_artist, core.genre, core.artist_genre, core.collection_item, "
    "core.playlist_contributor, core.collection_item_disabled, core.collection_item_expanded, "
    "core.station, core.station_country, core.station_codec, core.station_tag, "
    "core.station_tag_link"
)


class CatalogRebuildAccess:
    @staticmethod
    @safe_async
    async def lock_async(session: AsyncSession) -> Result[bool]:
        """Serialize rebuilds across application processes for this transaction."""
        await session.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:lock_key))"),
            {"lock_key": "rockit-core-catalog-rebuild"},
        )
        return Result[bool].ok(True)

    @staticmethod
    @safe_async
    async def get_requests_async(session: AsyncSession) -> Result[list[str]]:
        rows = await session.execute(
            select(CoreCatalogRebuildRequestRow.business).order_by(
                CoreCatalogRebuildRequestRow.business
            )
        )
        return Result[list[str]].ok(list(rows.scalars()))

    @staticmethod
    @safe_async
    async def delete_requests_async(session: AsyncSession, businesses: list[str]) -> Result[bool]:
        await session.execute(
            delete(CoreCatalogRebuildRequestRow).where(
                CoreCatalogRebuildRequestRow.business.in_(businesses)
            )
        )
        await session.flush()
        return Result[bool].ok(True)

    @staticmethod
    @safe_async
    async def analyze_async(session: AsyncSession) -> Result[bool]:
        """Refresh planner statistics after bulk catalog changes."""
        await session.execute(text(f"ANALYZE {_CATALOG_TABLES}"))
        return Result[bool].ok(True)
