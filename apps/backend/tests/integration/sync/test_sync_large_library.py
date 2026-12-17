"""The large-library fixture against real PostgreSQL, and a bootstrap over it.

The default run seeds ``SMALL_LIBRARY`` so the suite stays fast. Set
``ROCKIT_SYNC_LARGE_LIBRARY=1`` to seed the full ``LARGE_LIBRARY`` (50,000 songs)
and print the bootstrap timing. Set ``ROCKIT_SYNC_FIXTURE_DUMP`` to a file path to
write the bootstrap there as JSON lines (totals, then one batch of row ops per
line) for the client benchmark in ``scripts/sync-bench``.
"""

import json
import os
import time
from pathlib import Path
from typing import cast

import pytest
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from core.framework.sync.features.media.mediaRows import (
    ALBUMS_TABLE,
    ARTISTS_TABLE,
    COLLECTIONS_TABLE,
    LIBRARY_TABLE,
    MEDIA_TABLE,
)
from core.framework.sync.features.media.mediaSource import MediaSyncSource
from core.framework.sync.syncConnection import PROTOCOL_VERSION, SyncConnection
from core.framework.sync.syncFixture import LARGE_LIBRARY, SMALL_LIBRARY, SyncFixture
from core.framework.sync.syncRegistry import SCHEMA_VERSION
from core.framework.sync.syncSource import SyncContext
from core.requests.sync.syncClientMessages import SyncHelloRequest
from core.responses.sync.syncServerMessages import SyncBootstrapRowsMessage
from tests.integration.sync.conftest import use_sync_engine

USER_ID = 1


async def test_bootstrap_over_the_large_library_fixture(
    database: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    shape = LARGE_LIBRARY if os.environ.get("ROCKIT_SYNC_LARGE_LIBRARY") else SMALL_LIBRARY
    started = time.perf_counter()
    seeded = await SyncFixture.seed_async(session=database, user_id=USER_ID, shape=shape)
    assert seeded.is_ok(), seeded.info()
    await database.commit()
    seeded_in = time.perf_counter() - started
    counts = seeded.result()
    assert counts.library == shape.albums + shape.playlists + shape.songs
    assert counts.playlist_entries == (
        shape.large_playlists * shape.large_playlist_entries
        + (shape.playlists - shape.large_playlists) * shape.playlist_entries
    )

    started = time.perf_counter()
    snapshot = await MediaSyncSource().snapshot_async(
        session=database, context=SyncContext(user_id=USER_ID)
    )
    assert snapshot.is_ok(), snapshot.info()
    assert snapshot.result().totals == {
        LIBRARY_TABLE: counts.library,
        COLLECTIONS_TABLE: counts.collections,
        MEDIA_TABLE: counts.media,
    }
    rows: dict[str, int] = {}
    catalog: dict[str, set[str]] = {ALBUMS_TABLE: set(), ARTISTS_TABLE: set()}
    largest = 0
    dump_path = os.environ.get("ROCKIT_SYNC_FIXTURE_DUMP")
    dump = Path(dump_path).open("w", encoding="utf-8") if dump_path else None
    if dump:
        dump.write(json.dumps({"totals": snapshot.result().totals}) + "\n")
    for batch in snapshot.result().batches:
        ops = await batch.build(database)
        assert ops.is_ok(), ops.info()
        if dump:
            dump.write(json.dumps([op.model_dump(mode="json") for op in ops.result()]) + "\n")
        for op in ops.result():
            rows[op.table] = rows.get(op.table, 0) + 1
            if op.table in catalog:
                catalog[op.table].add(op.key)
            if op.table == COLLECTIONS_TABLE and op.value is not None:
                entries = op.value["entries"]
                assert isinstance(entries, list)
                largest = max(largest, len(cast(list[object], entries)))
    built_in = time.perf_counter() - started
    if dump:
        dump.close()

    # Songs point at shared album and artist rows, each sent once.
    assert {table: rows[table] for table in snapshot.result().totals} == snapshot.result().totals
    assert rows[ALBUMS_TABLE] == len(catalog[ALBUMS_TABLE]) == shape.albums
    assert rows[ARTISTS_TABLE] == len(catalog[ARTISTS_TABLE]) == shape.artists
    assert largest == shape.large_playlist_entries

    # The same bootstrap through a connection: one session per batch, built ahead.
    await use_sync_engine(database=database, monkeypatch=monkeypatch)
    received: dict[str, int] = {}

    async def receive(message: BaseModel) -> None:
        if isinstance(message, SyncBootstrapRowsMessage):
            for op in message.ops:
                received[op.table] = received.get(op.table, 0) + 1

    started = time.perf_counter()
    connection = SyncConnection(user_id=USER_ID, send=receive)
    connected = await connection.start_async(
        hello=SyncHelloRequest(protocol=PROTOCOL_VERSION, schemaVersion=SCHEMA_VERSION, cursor=None)
    )
    sent_in = time.perf_counter() - started
    await connection.close_async()
    assert connected.is_ok(), connected.message()
    assert received == rows

    print(
        f"\nsync fixture: seeded {sum(rows.values())} rows in {seeded_in:.2f}s, "
        f"built the bootstrap in {built_in:.2f}s ({len(snapshot.result().batches)} batches), "
        f"sent it through a connection in {sent_in:.2f}s"
    )
