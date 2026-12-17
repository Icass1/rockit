"""The user's bookmarks, as the client table ``bookmarks``.

Each row is keyed by the bookmark's public id. Clients read them to split media
into queue sections, so a queue is built on the device. Bookmarks are still written
through REST; the change log delivers the resulting rows.
"""

from typing import ClassVar

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.bookmarkAccess import BookmarkAccess, BookmarkSyncRecord
from core.enums.bookmarkModeEnum import BookmarkModeEnum
from core.framework.sync.syncRegistry import register_sync_source
from core.framework.sync.userTableSource import UserTableSyncSource
from core.types.sync.syncRows import SyncBookmarkRow
from logger import getLogger
from result import Result

logger = getLogger(__name__)

BOOKMARKS_TABLE = "bookmarks"


def _row(record: BookmarkSyncRecord) -> SyncBookmarkRow:
    return SyncBookmarkRow(
        publicId=record.public_id,
        mediaPublicId=record.media_public_id,
        timestamp=record.timestamp,
        description=record.description,
        mode=BookmarkModeEnum(record.mode_key).name,
        addedAt=record.date_added,
    )


class BookmarksSyncSource(UserTableSyncSource):
    name: ClassVar[str] = "bookmarks"
    table: ClassVar[str] = BOOKMARKS_TABLE
    core_table: ClassVar[str] = "bookmark"

    async def rows_async(
        self, session: AsyncSession, user_id: int, keys: list[str] | None
    ) -> Result[dict[str, BaseModel]]:
        records = await BookmarkAccess.sync_records_async(
            session=session, user_id=user_id, public_ids=keys
        )
        if records.is_not_ok():
            logger.error(f"Could not read bookmarks. {records.info()}")
            return Result[dict[str, BaseModel]].from_result(records)
        return Result[dict[str, BaseModel]].ok(
            {record.public_id: _row(record) for record in records.result()}
        )


register_sync_source(BookmarksSyncSource())
