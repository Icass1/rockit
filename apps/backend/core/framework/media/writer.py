"""Framework boundary for publishing provider media to the core catalog.

Each provider business exposes one ``MediaPublisher`` in ``<business>/framework/coreMedia.py``.
Its framework code calls the publisher after every successful provider write, and the
catalog rebuild uses the same publisher, so a provider's core mapping lives in one reader.
"""

from collections.abc import Awaitable
from typing import Protocol

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.mediaWriteAccess import MediaWriteAccess
from core.models.mediaWriteData import CollectionItemsWriteData, MediaWriteData
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class MediaDataReader(Protocol):
    """Reads a provider's records for core media IDs it owns."""

    def __call__(
        self, session: AsyncSession, media_ids: list[int]
    ) -> Awaitable[Result[MediaWriteData]]: ...


class CollectionItemsReader(Protocol):
    """Reads individual provider collection entries by their provider item IDs."""

    def __call__(
        self, session: AsyncSession, item_ids: list[int]
    ) -> Awaitable[Result[CollectionItemsWriteData]]: ...


class MediaPublisher:
    """Publishes one provider business's records through core persistence."""

    def __init__(
        self,
        business: str,
        reader: MediaDataReader,
        items_reader: CollectionItemsReader | None = None,
    ) -> None:
        self.business = business
        self._reader = reader
        self._items_reader = items_reader

    async def publish_async(
        self,
        session: AsyncSession,
        media_ids: list[int] | None = None,
        public_ids: list[str] | None = None,
    ) -> Result[bool]:
        """Replace the core rows of the given media owned by this business."""
        owned = await MediaWriteAccess.get_owned_ids_async(
            session=session,
            business=self.business,
            media_ids=media_ids or [],
            public_ids=public_ids or [],
        )
        if owned.is_not_ok():
            logger.error("Cannot resolve %s media for core: %s", self.business, owned.info())
            return Result[bool].from_result(owned)
        return await self.publish_owned_async(session=session, media_ids=owned.result())

    async def publish_owned_async(
        self, session: AsyncSession, media_ids: list[int]
    ) -> Result[bool]:
        """Publish media IDs already known to belong to this business."""
        if not media_ids:
            return Result[bool].ok(True)
        data = await self._reader(session=session, media_ids=media_ids)
        if data.is_not_ok():
            logger.error("Cannot read %s media for core: %s", self.business, data.info())
            return Result[bool].from_result(data)
        saved = await MediaWriteAccess.save_async(session=session, data=data.result())
        if saved.is_not_ok():
            logger.error("Cannot update core media for %s: %s", self.business, saved.info())
        return saved

    async def publish_items_async(self, session: AsyncSession, item_ids: list[int]) -> Result[bool]:
        """Publish individual collection entries without rewriting their whole collection."""
        if self._items_reader is None:
            logger.error("Provider %s cannot publish individual collection items", self.business)
            return Result(code=ResultCode.NOT_IMPLEMENTED, message="Item publishing unsupported")
        if not item_ids:
            return Result[bool].ok(True)
        data = await self._items_reader(session=session, item_ids=item_ids)
        if data.is_not_ok():
            logger.error("Cannot read %s collection items: %s", self.business, data.info())
            return Result[bool].from_result(data)
        saved = await MediaWriteAccess.save_items_async(session=session, data=data.result())
        if saved.is_not_ok():
            logger.error("Cannot update core items for %s: %s", self.business, saved.info())
        return saved

    async def list_media_ids_async(
        self, session: AsyncSession, after_id: int, limit: int
    ) -> Result[list[int]]:
        """Page through every core media ID owned by this business."""
        return await MediaWriteAccess.list_owned_ids_async(
            session=session, business=self.business, after_id=after_id, limit=limit
        )
