from collections.abc import Sequence
from datetime import datetime
from typing import NamedTuple

from sqlalchemy import Result as DBResult
from sqlalchemy import Select, select
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.bookmark import BookmarkRow
from core.access.db.ormModels.media import CoreMediaRow
from core.utils.createId import create_id
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class BookmarkSyncRecord(NamedTuple):
    """A bookmark with its media's public id, as the sync source sends it."""

    public_id: str
    media_public_id: str
    timestamp: float
    description: str | None
    mode_key: int
    date_added: datetime


class BookmarkAccess:
    @staticmethod
    @safe_async
    async def sync_records_async(
        session: AsyncSession, user_id: int, public_ids: list[str] | None
    ) -> Result[list[BookmarkSyncRecord]]:
        """The user's bookmarks with their media's public id: those in ``public_ids``, or all."""

        stmt = (
            select(
                BookmarkRow.public_id,
                CoreMediaRow.public_id,
                BookmarkRow.timestamp,
                BookmarkRow.description,
                BookmarkRow.mode_key,
                BookmarkRow.date_added,
            )
            .join(CoreMediaRow, CoreMediaRow.id == BookmarkRow.media_id)
            .where(BookmarkRow.user_id == user_id)
            .order_by(BookmarkRow.id)
        )
        if public_ids is not None:
            stmt = stmt.where(BookmarkRow.public_id.in_(public_ids))
        rows = (await session.execute(stmt)).all()
        return Result(
            code=ResultCode.OK,
            message="OK",
            result=[
                BookmarkSyncRecord(
                    public_id=row[0],
                    media_public_id=row[1],
                    timestamp=row[2],
                    description=row[3],
                    mode_key=row[4],
                    date_added=row[5],
                )
                for row in rows
            ],
        )

    @staticmethod
    @safe_async
    async def get_bookmarks_by_user_async(
        session: AsyncSession, user_id: int
    ) -> Result[list[BookmarkRow]]:
        """Get all bookmarks for a user."""

        stmt: Select[tuple[BookmarkRow]] = select(BookmarkRow).where(BookmarkRow.user_id == user_id)
        result: DBResult[tuple[BookmarkRow]] = await session.execute(stmt)
        rows: Sequence[BookmarkRow] = result.scalars().all()
        return Result(code=ResultCode.OK, message="OK", result=list(rows))

    @staticmethod
    @safe_async
    async def get_bookmarks_by_user_and_media_async(
        session: AsyncSession, user_id: int, media_id: int
    ) -> Result[list[BookmarkRow]]:
        """Get all bookmarks for a user filtered by media."""

        stmt: Select[tuple[BookmarkRow]] = select(BookmarkRow).where(
            BookmarkRow.user_id == user_id,
            BookmarkRow.media_id == media_id,
        )
        result: DBResult[tuple[BookmarkRow]] = await session.execute(stmt)
        rows: Sequence[BookmarkRow] = result.scalars().all()
        return Result(code=ResultCode.OK, message="OK", result=list(rows))

    @staticmethod
    @safe_async
    async def get_bookmark_timestamps_by_user_and_medias_async(
        session: AsyncSession, user_id: int, media_ids: list[int]
    ) -> Result[list[tuple[int, float, int]]]:
        """Load the viewer's queue section markers without hydrating related media."""
        stmt = select(BookmarkRow.media_id, BookmarkRow.timestamp, BookmarkRow.mode_key).where(
            BookmarkRow.user_id == user_id, BookmarkRow.media_id.in_(media_ids)
        )
        rows = (await session.execute(stmt)).all()
        return Result(
            code=ResultCode.OK, message="OK", result=[(row[0], row[1], row[2]) for row in rows]
        )

    @staticmethod
    @safe_async
    async def get_queue_bookmark_names_async(
        session: AsyncSession, user_id: int, media_ids: list[int]
    ) -> Result[list[tuple[int, float, str | None]]]:
        """Load bookmark labels for queue entries in one query."""
        stmt = (
            select(BookmarkRow.media_id, BookmarkRow.timestamp, BookmarkRow.description)
            .where(BookmarkRow.user_id == user_id, BookmarkRow.media_id.in_(media_ids))
            .order_by(BookmarkRow.id)
        )
        rows = (await session.execute(stmt)).all()
        return Result(code=ResultCode.OK, message="OK", result=[(r[0], r[1], r[2]) for r in rows])

    @staticmethod
    @safe_async
    async def bookmark_owner_async(session: AsyncSession, public_id: str) -> Result[int]:
        """The id of the user who owns a bookmark; NOT_FOUND when there is none."""

        stmt = select(BookmarkRow.user_id).where(BookmarkRow.public_id == public_id)
        owner = (await session.execute(stmt)).scalar_one_or_none()
        if owner is None:
            return Result(code=ResultCode.NOT_FOUND, message="Bookmark not found.")
        return Result(code=ResultCode.OK, message="OK", result=owner)

    @staticmethod
    @safe_async
    async def get_bookmark_by_public_id_async(
        session: AsyncSession, public_id: str, user_id: int
    ) -> Result[BookmarkRow]:
        """Get a single bookmark by its public_id, scoped to a user."""

        stmt: Select[tuple[BookmarkRow]] = select(BookmarkRow).where(
            BookmarkRow.public_id == public_id,
            BookmarkRow.user_id == user_id,
        )
        result: DBResult[tuple[BookmarkRow]] = await session.execute(stmt)
        row: BookmarkRow | None = result.scalars().first()
        if row is None:
            return Result(code=ResultCode.NOT_FOUND, message="Bookmark not found")
        return Result(code=ResultCode.OK, message="OK", result=row)

    @staticmethod
    @safe_async
    async def create_bookmark_async(
        session: AsyncSession,
        user_id: int,
        media_id: int,
        timestamp: float,
        mode_key: int,
        description: str | None,
        public_id: str | None = None,
    ) -> Result[BookmarkRow]:
        """Create a new bookmark, under ``public_id`` when the client chose one."""

        row = BookmarkRow(
            public_id=public_id or create_id(32),
            user_id=user_id,
            media_id=media_id,
            timestamp=timestamp,
            mode_key=mode_key,
            description=description,
        )
        session.add(row)
        await session.flush()
        await session.refresh(row)
        return Result(code=ResultCode.OK, message="OK", result=row)

    @staticmethod
    @safe_async
    async def update_bookmark_async(
        session: AsyncSession,
        bookmark: BookmarkRow,
        timestamp: float | None,
        mode_key: int | None,
        description: str | None,
    ) -> Result[BookmarkRow]:
        """Update mutable fields of a bookmark."""

        if timestamp is not None:
            bookmark.timestamp = timestamp
        if mode_key is not None:
            bookmark.mode_key = mode_key
        if description is not None:
            bookmark.description = description
        await session.flush()
        await session.refresh(bookmark)
        return Result(code=ResultCode.OK, message="OK", result=bookmark)

    @staticmethod
    @safe_async
    async def delete_bookmark_async(session: AsyncSession, bookmark: BookmarkRow) -> Result[bool]:
        """Delete a bookmark."""

        await session.delete(bookmark)
        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=True)

    @staticmethod
    @safe_async
    async def get_media_by_public_id_async(
        session: AsyncSession, media_public_id: str
    ) -> Result[CoreMediaRow]:
        """Resolve a media public_id to its internal row."""

        stmt: Select[tuple[CoreMediaRow]] = select(CoreMediaRow).where(
            CoreMediaRow.public_id == media_public_id
        )
        result: DBResult[tuple[CoreMediaRow]] = await session.execute(stmt)
        row: CoreMediaRow | None = result.scalars().first()
        if row is None:
            return Result(code=ResultCode.NOT_FOUND, message="Media not found")
        return Result(code=ResultCode.OK, message="OK", result=row)
