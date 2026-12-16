"""How far a catalog change spreads: one rename, many connected users."""

import time
from collections.abc import Generator
from contextlib import contextmanager
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import event, insert, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from core.access.corePlaylistAccess import CorePlaylistAccess, NewCorePlaylistEntry
from core.access.db.shared_metadata import shared_metadata
from core.access.syncAccess import SyncAccess, SyncChangeRecord
from core.framework.sync.features.media.mediaSource import MediaSyncSource
from core.framework.sync.syncSource import SyncContext

USERS = 30
LIBRARY_SIZE = 20
ENTRIES = 10
HOLDER_ID = 1
_NOW = datetime(2026, 1, 1, tzinfo=UTC)


@contextmanager
def _counted(session: AsyncSession) -> Generator[list[str]]:
    """The SQL statements the session runs inside the block."""
    engine = session.bind
    assert isinstance(engine, AsyncEngine)
    statements: list[str] = []

    def count(*args: object) -> None:
        statements.append(str(args[2]))

    event.listen(engine.sync_engine, "before_cursor_execute", count)
    try:
        yield statements
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", count)


async def _playlist(session: AsyncSession, owner_id: int, name: str) -> int:
    created = await CorePlaylistAccess.create_playlist_async(
        session=session,
        provider_id=2,
        provider_url="",
        name=name,
        description=None,
        image_id=None,
        owner_id=owner_id,
        owner_name=f"user-{owner_id}",
        is_public=True,
    )
    assert created.is_ok(), created.info()
    return created.result().id


async def _seed(session: AsyncSession) -> int:
    """USERS users with libraries of playlists; returns the collection only HOLDER_ID keeps."""
    await session.execute(
        insert(shared_metadata.tables["core.user"]),
        [
            dict(id=i, public_id=f"user-{i}", username=f"user-{i}", image_id=1)
            for i in range(3, USERS + 1)
        ],
    )
    leaves = [await _playlist(session, HOLDER_ID, f"leaf {i}") for i in range(ENTRIES)]
    target = await _playlist(session, HOLDER_ID, "Renamed")
    library = shared_metadata.tables["core.user_library_media"]
    for user_id in range(1, USERS + 1):
        for n in range(LIBRARY_SIZE):
            playlist_id = await _playlist(session, user_id, f"{user_id}-{n}")
            added = await CorePlaylistAccess.append_playlist_media_async(
                session=session,
                playlist_id=playlist_id,
                entries=[NewCorePlaylistEntry(media_id=leaf, added_at=_NOW) for leaf in leaves],
            )
            assert added.is_ok(), added.info()
            await session.execute(
                insert(library), dict(user_id=user_id, media_id=playlist_id, date_added=_NOW)
            )
    await session.execute(
        insert(library), dict(user_id=HOLDER_ID, media_id=target, date_added=_NOW)
    )
    await session.commit()
    await session.execute(text("ANALYZE"))
    return target


async def test_a_rename_costs_one_query_for_users_who_do_not_hold_it(
    database: AsyncSession,
) -> None:
    target = await _seed(database)
    rename = [
        SyncChangeRecord(
            seq=1, table_name="playlist", op="U", row_data={"id": target}, old_data=None
        )
    ]
    source = MediaSyncSource()
    per_user: dict[int, int] = {}
    ops_per_user: dict[int, int] = {}
    started = time.perf_counter()
    for user_id in range(1, USERS + 1):
        with _counted(database) as statements:
            ops = await source.changes_async(
                session=database, context=SyncContext(user_id=user_id), changes=rename
            )
        assert ops.is_ok(), ops.info()
        per_user[user_id] = len(statements)
        ops_per_user[user_id] = len(ops.result())
    elapsed_ms = (time.perf_counter() - started) * 1000

    print(
        f"\nfan-out: {USERS} users, {elapsed_ms:.0f} ms in all; queries per user "
        f"{sorted(set(per_user.values()))}; holder {per_user[HOLDER_ID]}"
    )
    assert ops_per_user[HOLDER_ID] == 1
    assert all(ops_per_user[u] == 0 for u in per_user if u != HOLDER_ID)
    # Everyone else rules the change out with one indexed query.
    assert all(per_user[u] == 1 for u in per_user if u != HOLDER_ID)


async def test_the_reach_check_walks_up_by_index(database: AsyncSession) -> None:
    """Each step looks parents up by index; no connection scans playlist_media."""
    engine = database.bind
    assert isinstance(engine, AsyncEngine)
    target = await _seed(database)
    captured: list[tuple[str, tuple[Any, ...]]] = []

    def grab(
        _conn: object,
        _cursor: object,
        statement: str,
        parameters: tuple[Any, ...],
        *_rest: object,
    ) -> None:
        captured.append((statement, tuple(parameters)))

    event.listen(engine.sync_engine, "before_cursor_execute", grab)
    try:
        reach = await SyncAccess.holds_any_async(
            session=database, user_id=2, ids=[target], subscriptions=[]
        )
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", grab)
    assert reach.is_ok() and reach.result() is False
    sql, params = captured[0]
    raw = (await (await database.connection()).get_raw_connection()).driver_connection
    assert raw is not None
    plan = "\n".join(row[0] for row in await raw.fetch("EXPLAIN " + sql, *params))
    assert "ix_core_playlist_media_media" in plan, plan
    assert "Seq Scan on playlist_media" not in plan, plan
