"""Upgrade existing queues and persist sections against disposable PostgreSQL databases."""

import os
from collections.abc import AsyncIterator
from uuid import uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, create_async_engine

from core.access.bookmarkAccess import BookmarkAccess
from core.access.collectionAccess import CollectionAccess
from core.access.db import migrations
from core.access.userQueueAccess import UserQueueAccess
from core.enums.queueTypeEnum import QueueTypeEnum
from core.framework.models.queue import QueueItem

pytestmark = pytest.mark.integration


@pytest.fixture
async def queue_database() -> AsyncIterator[AsyncEngine]:
    url = os.environ.get("ROCKIT_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set ROCKIT_TEST_DATABASE_URL to a dedicated PostgreSQL test server")
    name = f"rockit_test_{uuid4().hex}"
    admin = create_async_engine(url, isolation_level="AUTOCOMMIT")
    async with admin.connect() as conn:
        await conn.execute(text(f'CREATE DATABASE "{name}"'))
    engine = create_async_engine(make_url(url).set(database=name))
    try:
        async with engine.begin() as conn:
            for statement in (
                "CREATE SCHEMA core",
                'CREATE TABLE core."user" (id INTEGER PRIMARY KEY, queue_type_key INTEGER, '
                "current_queue_id INTEGER, current_time_ms INTEGER)",
                "CREATE TABLE core.user_queue (id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, "
                "media_id INTEGER NOT NULL, list_media_id INTEGER, queue_id INTEGER NOT NULL, "
                "sorted_index INTEGER NOT NULL, random_index INTEGER NOT NULL, "
                "date_added TIMESTAMPTZ DEFAULT NOW(), UNIQUE (user_id, queue_id), "
                "UNIQUE (user_id, sorted_index), UNIQUE (user_id, random_index))",
                'INSERT INTO core."user" VALUES (42, 2, 0, 0)',
                "CREATE TABLE core.bookmark (user_id INTEGER, media_id INTEGER, "
                "timestamp DOUBLE PRECISION, mode_key INTEGER)",
                "INSERT INTO core.bookmark VALUES (42, 7, 0, 1), (42, 7, 10, 2), "
                "(99, 7, 20, 1), (42, 8, 30, 1)",
                "INSERT INTO core.user_queue "
                "(user_id, media_id, queue_id, sorted_index, random_index) "
                "VALUES (42, 7, 0, 0, 0)",
            ):
                await conn.execute(text(statement))
        yield engine
    finally:
        await engine.dispose()
        async with admin.connect() as conn:
            await conn.execute(text(f'DROP DATABASE "{name}" WITH (FORCE)'))
        await admin.dispose()


async def test_migration_and_both_queue_writers_preserve_nullable_bounds(
    queue_database: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    migration = next(item for item in migrations.MIGRATIONS if item.name == "add_queue_time_bounds")
    monkeypatch.setattr(migrations, "MIGRATIONS", (migration,))
    await migrations.apply_migrations_async(engine=queue_database)
    await migrations.apply_migrations_async(engine=queue_database)
    async with AsyncSession(queue_database) as session:
        legacy = await session.execute(
            text("SELECT start_time_ms, end_time_ms FROM core.user_queue")
        )
        assert tuple(legacy.one()) == (None, None)
        bounds = [(None, None), (1000, None), (None, 5000), (1000, 5000)]
        items = [
            QueueItem(
                media_id=7,
                queue_id=i,
                list_id=None,
                sorted_index=i,
                random_index=3 - i,
                start_time_ms=start,
                end_time_ms=end,
            )
            for i, (start, end) in enumerate(bounds)
        ]
        saved = await CollectionAccess.save_queue_async(
            session=session, user_id=42, queue_items=items, start_by_queue_type={1: 3, 2: 1}
        )
        assert saved.is_ok(), saved.info()
        selected = await session.execute(
            text('SELECT current_queue_id, current_time_ms FROM core."user" WHERE id = 42')
        )
        assert tuple(selected.one()) == (1, 1000)
        loaded = await session.execute(
            text("SELECT start_time_ms, end_time_ms FROM core.user_queue ORDER BY sorted_index")
        )
        assert [tuple(row) for row in loaded] == bounds
        saved_again = await UserQueueAccess.save_user_queue_async(
            session=session, user_id=42, queue_items=items
        )
        assert saved_again.is_ok(), saved_again.info()
        loaded_again = await session.execute(
            text("SELECT start_time_ms, end_time_ms FROM core.user_queue ORDER BY sorted_index")
        )
        assert [tuple(row) for row in loaded_again] == bounds


async def test_bookmark_marker_lookup_is_scoped_to_viewer_and_requested_media(
    queue_database: AsyncEngine,
) -> None:
    async with AsyncSession(queue_database) as session:
        result = await BookmarkAccess.get_bookmark_timestamps_by_user_and_medias_async(
            session=session, user_id=42, media_ids=[7]
        )
        assert result.is_ok(), result.info()
        assert sorted(result.result()) == [(7, 0, 1), (7, 10, 2)]


async def test_switching_shuffle_preserves_sorted_order_and_rerolls_the_queue(
    queue_database: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    def keep_order(_: list[int]) -> None:
        pass

    monkeypatch.setattr("core.access.userQueueAccess.shuffle", keep_order)
    async with AsyncSession(queue_database) as session:
        await session.execute(
            text(
                "INSERT INTO core.user_queue "
                "(user_id, media_id, queue_id, sorted_index, random_index) "
                "VALUES (42, 8, 1, 1, 1), (42, 9, 2, 2, 2), (42, 10, 3, 3, 3)"
            )
        )
        await session.execute(
            text('UPDATE core."user" SET current_queue_id = 1, current_time_ms = 27000')
        )
        await session.commit()

        for mode, expected in [
            (QueueTypeEnum.RANDOM, [1, 0, 2, 3]),
            (QueueTypeEnum.SORTED, [0, 1, 2, 3]),
            (QueueTypeEnum.RANDOM, [1, 2, 0, 3]),
            (QueueTypeEnum.RANDOM, [1, 2, 0, 3]),
        ]:
            result = await UserQueueAccess.change_queue_type_async(
                session=session, user_id=42, queue_type=mode
            )
            assert result.is_ok(), result.info()
            column = "random_index" if mode is QueueTypeEnum.RANDOM else "sorted_index"
            ordered = await session.scalars(
                text(f"SELECT queue_id FROM core.user_queue WHERE user_id = 42 ORDER BY {column}")
            )
            assert list(ordered) == expected
            user_state = await session.execute(
                text(
                    "SELECT queue_type_key, current_queue_id, current_time_ms "
                    'FROM core."user" WHERE id = 42'
                )
            )
            assert user_state.one() == (mode.value, 1, 27000)


async def test_migration_lets_upgraded_databases_reshuffle_the_queue(
    queue_database: AsyncEngine, monkeypatch: pytest.MonkeyPatch
) -> None:
    async with queue_database.begin() as conn:
        for statement in (
            "CREATE FUNCTION core.no_update() RETURNS trigger AS $$ BEGIN "
            "RAISE EXCEPTION 'UPDATEs are not allowed on this table'; END; $$ LANGUAGE plpgsql",
            "CREATE TRIGGER user_queue_no_update BEFORE UPDATE ON core.user_queue "
            "FOR EACH ROW EXECUTE FUNCTION core.no_update()",
            "INSERT INTO core.user_queue "
            "(user_id, media_id, queue_id, sorted_index, random_index) "
            "VALUES (42, 8, 1, 1, 1), (42, 9, 2, 2, 2)",
        ):
            await conn.execute(text(statement))

    async with AsyncSession(queue_database) as session:
        blocked = await UserQueueAccess.change_queue_type_async(
            session=session, user_id=42, queue_type=QueueTypeEnum.RANDOM
        )
        assert blocked.is_not_ok()

    migration = next(
        item for item in migrations.MIGRATIONS if item.name == "drop_legacy_no_update_triggers"
    )
    monkeypatch.setattr(migrations, "MIGRATIONS", (migration,))
    await migrations.apply_migrations_async(engine=queue_database)

    async with AsyncSession(queue_database) as session:
        result = await UserQueueAccess.change_queue_type_async(
            session=session, user_id=42, queue_type=QueueTypeEnum.RANDOM
        )
        assert result.is_ok(), result.info()
        indexes = await session.scalars(
            text("SELECT random_index FROM core.user_queue ORDER BY random_index")
        )
        assert list(indexes) == [0, 1, 2]
