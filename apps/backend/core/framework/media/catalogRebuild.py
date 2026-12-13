"""Rebuild the core catalog from provider records through each provider's publisher.

The rebuild uses the same readers as everyday provider writes, so a provider's
mapping to core exists once. It backfills upgraded installations and repairs
catalog drift after database edits made outside the application.
"""

from importlib import import_module
from pathlib import Path

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.catalogRebuildAccess import CatalogRebuildAccess
from core.access.db import db_context
from core.framework.media.writer import MediaPublisher
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)

ALL_BUSINESSES = "*"
_BACKEND_ROOT = Path(__file__).resolve().parents[3]


class CatalogRebuild:
    @staticmethod
    def get_publishers(business: str | None = None) -> Result[list[MediaPublisher]]:
        """Find every installed provider business's publisher, including disabled ones."""
        publishers: list[MediaPublisher] = []
        for path in sorted(_BACKEND_ROOT.glob("*/framework/coreMedia.py")):
            name = path.parent.parent.name
            if business is not None and name != business:
                continue
            module = import_module(f"{name}.framework.coreMedia")
            publisher = getattr(module, "core_media", None)
            if not isinstance(publisher, MediaPublisher):
                logger.error("Provider business %s has no core media publisher", name)
                return Result(code=ResultCode.GENERAL_ERROR, message="Missing core publisher")
            publishers.append(publisher)
        if business is not None and not publishers:
            logger.error("Unknown provider business for catalog rebuild: %s", business)
            return Result(code=ResultCode.NOT_FOUND, message="Unknown provider business")
        return Result[list[MediaPublisher]].ok(publishers)

    @staticmethod
    async def rebuild_async(
        session: AsyncSession, business: str | None = None, batch_size: int = 500
    ) -> Result[int]:
        """Republish every core media item of one business, or of all businesses."""
        publishers = CatalogRebuild.get_publishers(business=business)
        if publishers.is_not_ok():
            logger.error("Cannot list catalog publishers: %s", publishers.info())
            return Result[int].from_result(publishers)
        locked = await CatalogRebuildAccess.lock_async(session=session)
        if locked.is_not_ok():
            logger.error("Cannot lock catalog rebuild: %s", locked.info())
            return Result[int].from_result(locked)
        published = 0
        for publisher in publishers.result():
            after_id = 0
            while True:
                page = await publisher.list_media_ids_async(
                    session=session, after_id=after_id, limit=batch_size
                )
                if page.is_not_ok():
                    logger.error("Cannot page %s media: %s", publisher.business, page.info())
                    return Result[int].from_result(page)
                media_ids = page.result()
                if not media_ids:
                    break
                saved = await publisher.publish_owned_async(session=session, media_ids=media_ids)
                if saved.is_not_ok():
                    logger.error("Cannot rebuild %s media: %s", publisher.business, saved.info())
                    return Result[int].from_result(saved)
                published += len(media_ids)
                after_id = media_ids[-1]
            logger.info("Rebuilt core catalog for %s", publisher.business)
        analyzed = await CatalogRebuildAccess.analyze_async(session=session)
        if analyzed.is_not_ok():
            logger.error("Cannot analyze rebuilt catalog: %s", analyzed.info())
            return Result[int].from_result(analyzed)
        return Result[int].ok(published)

    @staticmethod
    async def run_requested_async(session: AsyncSession) -> Result[int]:
        """Apply rebuilds queued by migrations; the caller commits the session."""
        locked = await CatalogRebuildAccess.lock_async(session=session)
        if locked.is_not_ok():
            logger.error("Cannot lock catalog rebuild: %s", locked.info())
            return Result[int].from_result(locked)
        requests = await CatalogRebuildAccess.get_requests_async(session=session)
        if requests.is_not_ok():
            logger.error("Cannot read catalog rebuild requests: %s", requests.info())
            return Result[int].from_result(requests)
        businesses = requests.result()
        if not businesses:
            return Result[int].ok(0)
        targets: list[str | None] = (
            [None] if ALL_BUSINESSES in businesses else list[str | None](businesses)
        )
        published = 0
        for business in targets:
            logger.info("Rebuilding core catalog for %s", business or "all providers")
            rebuilt = await CatalogRebuild.rebuild_async(session=session, business=business)
            if rebuilt.is_not_ok():
                logger.error("Requested catalog rebuild failed: %s", rebuilt.info())
                return rebuilt
            published += rebuilt.result()
        cleared = await CatalogRebuildAccess.delete_requests_async(
            session=session, businesses=businesses
        )
        if cleared.is_not_ok():
            logger.error("Cannot clear catalog rebuild requests: %s", cleared.info())
            return Result[int].from_result(cleared)
        return Result[int].ok(published)

    @staticmethod
    async def ensure_requested_async() -> Result[int]:
        """Apply requested rebuilds in their own transaction before the backend serves."""
        async with db_context.session_scope_async() as session:
            rebuilt = await CatalogRebuild.run_requested_async(session=session)
            if rebuilt.is_not_ok():
                logger.error("Core catalog rebuild failed: %s", rebuilt.info())
                await session.rollback()
                return rebuilt
            if rebuilt.result():
                logger.info("Rebuilt %s core catalog media", rebuilt.result())
            return rebuilt
