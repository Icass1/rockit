"""The bookmarks source against real PostgreSQL: snapshot, changes and deletes."""

from collections.abc import Mapping

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from core.access.syncAccess import SyncAccess
from core.access.syncFixtureAccess import SyncFixtureShape
from core.access.syncSchemaAccess import SyncSchemaAccess
from core.framework.sync.features.bookmarks.bookmarksSource import (
    BOOKMARKS_TABLE,
    BookmarksSyncSource,
)
from core.framework.sync.syncFixture import SyncFixture
from core.framework.sync.syncMutations import SyncMutations
from core.framework.sync.syncRegistry import SyncRegistry
from core.framework.sync.syncSource import SyncContext
from core.responses.sync.syncServerMessages import SyncRowOp

OWNER_ID = 1
OTHER_ID = 2
_SHAPE = SyncFixtureShape(
    artists=1,
    albums=1,
    songs=2,
    playlists=0,
    large_playlists=0,
    large_playlist_entries=0,
    playlist_entries=0,
)


async def _install(session: AsyncSession) -> None:
    engine = session.bind
    assert isinstance(engine, AsyncEngine)
    installed = await SyncSchemaAccess.install_async(
        engine=engine, watched_tables=SyncRegistry.watched_tables()
    )
    assert installed.is_ok(), installed.info()


async def _song(session: AsyncSession) -> tuple[int, str]:
    seeded = await SyncFixture.seed_async(session=session, user_id=OWNER_ID, shape=_SHAPE)
    assert seeded.is_ok(), seeded.info()
    await session.commit()
    row = (
        await session.execute(
            text(
                "SELECT m.id, m.public_id FROM core.media m JOIN core.song s ON s.id = m.id "
                "ORDER BY m.id LIMIT 1"
            )
        )
    ).one()
    return row[0], row[1]


async def _max_seq(session: AsyncSession) -> int:
    bounds = await SyncAccess.log_bounds_async(session=session)
    assert bounds.is_ok(), bounds.info()
    return bounds.result()[1]


async def _ops(session: AsyncSession, user_id: int, after: int) -> list[SyncRowOp]:
    changes = await SyncAccess.changes_since_async(session=session, after_seq=after, limit=1000)
    assert changes.is_ok(), changes.info()
    ops = await BookmarksSyncSource().changes_async(
        session=session, context=SyncContext(user_id=user_id), changes=changes.result()
    )
    assert ops.is_ok(), ops.info()
    return ops.result()


async def test_bookmark_writes_reach_the_bookmarks_table(database: AsyncSession) -> None:
    await _install(database)
    media_id, media_public_id = await _song(database)

    start = await _max_seq(database)
    await database.execute(
        text(
            "INSERT INTO core.bookmark (public_id, user_id, media_id, timestamp, description, "
            "mode_key) VALUES ('bm-1', :user, :media, 12.5, 'Chorus', 1)"
        ),
        {"user": OWNER_ID, "media": media_id},
    )
    await database.commit()

    puts = await _ops(database, OWNER_ID, after=start)
    assert [(op.table, op.key) for op in puts] == [(BOOKMARKS_TABLE, "bm-1")]
    value = puts[0].value
    assert value is not None
    assert value["mediaPublicId"] == media_public_id
    assert value["timestamp"] == 12.5
    assert value["description"] == "Chorus"
    assert value["mode"] == "NOTHING"
    # Another user's connection is not told about it.
    assert await _ops(database, OTHER_ID, after=start) == []

    snapshot = await BookmarksSyncSource().snapshot_async(
        session=database, context=SyncContext(user_id=OWNER_ID)
    )
    assert snapshot.is_ok(), snapshot.info()
    assert snapshot.result().totals == {BOOKMARKS_TABLE: 1}

    start = await _max_seq(database)
    await database.execute(text("UPDATE core.bookmark SET mode_key = 2 WHERE public_id = 'bm-1'"))
    await database.commit()
    updates = await _ops(database, OWNER_ID, after=start)
    assert [op.value["mode"] for op in updates if op.value] == ["AUTOSKIP"]

    start = await _max_seq(database)
    await database.execute(text("DELETE FROM core.bookmark WHERE public_id = 'bm-1'"))
    await database.commit()
    deletes = await _ops(database, OWNER_ID, after=start)
    assert [(op.table, op.key, op.value) for op in deletes] == [(BOOKMARKS_TABLE, "bm-1", None)]


async def _run(
    session: AsyncSession, user_id: int, mutation_id: str, name: str, args: Mapping[str, object]
) -> str | None:
    """Run one mutation; None when accepted, else the rejection."""
    result = await SyncMutations.run_async(
        session=session, user_id=user_id, mutation_id=mutation_id, name=name, args=dict(args)
    )
    if result.is_ok():
        await session.commit()
        return None
    await session.rollback()
    return result.message()


BOOKMARK_ID = "b" * 32


async def test_bookmark_mutations_write_core_and_reach_the_log(database: AsyncSession) -> None:
    await _install(database)
    _, media_public_id = await _song(database)
    add = {
        "publicId": BOOKMARK_ID,
        "mediaPublicId": media_public_id,
        "timestamp": 42.0,
        "description": "Bridge",
        "mode": "NOTHING",
    }

    start = await _max_seq(database)
    assert await _run(database, OWNER_ID, "m1", "bookmark.add", add) is None
    puts = await _ops(database, OWNER_ID, after=start)
    assert [(op.key, op.value["timestamp"] if op.value else None) for op in puts] == [
        (BOOKMARK_ID, 42.0)
    ]
    # Adding it again (a resent outbox) changes nothing.
    before = await _max_seq(database)
    assert await _run(database, OWNER_ID, "m2", "bookmark.add", add) is None
    assert await _max_seq(database) == before

    # Another user can neither take the id nor edit or remove the bookmark.
    assert await _run(database, OTHER_ID, "m3", "bookmark.add", add) == "SYNC_BOOKMARK_NOT_FOUND"
    assert (
        await _run(database, OTHER_ID, "m4", "bookmark.update", {"publicId": BOOKMARK_ID})
        == "SYNC_BOOKMARK_NOT_FOUND"
    )
    assert (
        await _run(database, OTHER_ID, "m5", "bookmark.remove", {"publicId": BOOKMARK_ID})
        == "SYNC_BOOKMARK_NOT_FOUND"
    )

    start = await _max_seq(database)
    update = {"publicId": BOOKMARK_ID, "timestamp": 50.5, "mode": "AUTOSKIP"}
    assert await _run(database, OWNER_ID, "m6", "bookmark.update", update) is None
    updated = await _ops(database, OWNER_ID, after=start)
    value = updated[0].value
    assert value is not None
    assert (value["timestamp"], value["mode"], value["description"]) == (
        50.5,
        "AUTOSKIP",
        "Bridge",
    )

    start = await _max_seq(database)
    remove = {"publicId": BOOKMARK_ID}
    assert await _run(database, OWNER_ID, "m7", "bookmark.remove", remove) is None
    deletes = await _ops(database, OWNER_ID, after=start)
    assert [(op.key, op.value) for op in deletes] == [(BOOKMARK_ID, None)]
    # Removing it again is accepted.
    assert await _run(database, OWNER_ID, "m8", "bookmark.remove", remove) is None


async def test_bookmark_add_rejects_bad_arguments(database: AsyncSession) -> None:
    await _install(database)
    _, media_public_id = await _song(database)
    base = {
        "publicId": BOOKMARK_ID,
        "mediaPublicId": media_public_id,
        "timestamp": 1.0,
        "description": None,
        "mode": "NOTHING",
    }
    invalid = "SYNC_INVALID_ARGUMENTS"
    assert await _run(database, OWNER_ID, "a1", "bookmark.add", {**base, "publicId": "x"}) == (
        invalid
    )
    assert await _run(database, OWNER_ID, "a2", "bookmark.add", {**base, "timestamp": -1}) == (
        invalid
    )
    assert await _run(
        database, OWNER_ID, "a3", "bookmark.add", {**base, "mediaPublicId": "nope"}
    ) == ("SYNC_MEDIA_NOT_FOUND")
    assert (
        await _run(database, OWNER_ID, "a4", "bookmark.update", {"publicId": BOOKMARK_ID})
        == "SYNC_BOOKMARK_NOT_FOUND"
    )
