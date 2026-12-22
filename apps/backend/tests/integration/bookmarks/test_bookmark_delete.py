"""Verify deleting bookmarks against PostgreSQL."""

import pytest
from sqlalchemy import insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.bookmark import BookmarkRow
from core.access.db.shared_metadata import shared_metadata
from core.enums.bookmarkModeEnum import BookmarkModeEnum
from core.framework.bookmark.bookmark import Bookmark
from result import ResultCode

pytestmark = pytest.mark.integration


@pytest.fixture
async def bookmark(database: AsyncSession) -> str:
    await database.execute(
        insert(shared_metadata.tables["core.media"]),
        dict(id=10, public_id="song-10", provider_id=2, media_type_key=4),
    )
    a_result = await Bookmark.create_bookmark_async(
        session=database,
        user_id=1,
        media_public_id="song-10",
        timestamp=12.5,
        mode=BookmarkModeEnum.NOTHING,
        description=None,
    )
    assert a_result.is_ok()
    await database.commit()
    return a_result.result().public_id


async def test_delete_bookmark_removes_the_row(database: AsyncSession, bookmark: str) -> None:
    a_result = await Bookmark.delete_bookmark_async(session=database, user_id=1, public_id=bookmark)
    await database.commit()

    assert a_result.is_ok()
    assert a_result.result() is True
    stmt = select(BookmarkRow).where(BookmarkRow.public_id == bookmark)
    assert (await database.execute(stmt)).scalar_one_or_none() is None


async def test_delete_bookmark_of_another_user_is_not_found(
    database: AsyncSession, bookmark: str
) -> None:
    a_result = await Bookmark.delete_bookmark_async(session=database, user_id=2, public_id=bookmark)
    await database.commit()

    assert a_result.code() == ResultCode.NOT_FOUND
    stmt = select(BookmarkRow).where(BookmarkRow.public_id == bookmark)
    assert (await database.execute(stmt)).scalar_one_or_none() is not None
