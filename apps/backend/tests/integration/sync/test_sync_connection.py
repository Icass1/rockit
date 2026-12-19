"""A sync connection end to end: bootstrap, live changes, mutations and catch-up."""

import asyncio
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

import pytest
from pydantic import BaseModel
from sqlalchemy import delete, insert, text
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.corePlaylistAccess import CorePlaylistAccess, NewCorePlaylistEntry
from core.access.db.shared_metadata import shared_metadata
from core.framework.sync import syncConnection, syncRegistry
from core.framework.sync.syncConnection import (
    PROTOCOL_UNSUPPORTED,
    PROTOCOL_VERSION,
    SyncConnection,
    is_supported_protocol,
)
from core.framework.sync.syncMetrics import sync_metrics
from core.framework.sync.syncRegistry import SCHEMA_VERSION, SyncRegistry
from core.framework.sync.userTableSource import UserTableSyncSource
from core.requests.sync.syncClientMessages import (
    SyncHelloRequest,
    SyncMutateRequest,
    SyncSubscribeRequest,
)
from result import Result
from tests.integration.sync.conftest import use_sync_engine

OWNER_ID = 1
OTHER_ID = 2
WAIT_SECONDS = 5.0


class _Client:
    """Collects what the server sends to one connection."""

    def __init__(self) -> None:
        self.messages: list[dict[str, Any]] = []
        self._arrived = asyncio.Event()

    async def send(self, message: BaseModel) -> None:
        self.messages.append(message.model_dump(mode="json"))
        self._arrived.set()

    def ops(self, start: int = 0) -> list[tuple[str, str, Any]]:
        return [
            (op["table"], op["key"], op["value"])
            for message in self.messages[start:]
            if message["type"] in ("bootstrap_rows", "changes")
            for op in message["ops"]
        ]

    async def wait_for(self, matches: Callable[[dict[str, Any]], bool], start: int = 0) -> None:
        async def wait() -> None:
            while not any(matches(message) for message in self.messages[start:]):
                self._arrived.clear()
                await self._arrived.wait()

        await asyncio.wait_for(wait(), timeout=WAIT_SECONDS)


async def _playlist(session: AsyncSession, name: str) -> tuple[int, str]:
    created = await CorePlaylistAccess.create_playlist_async(
        session=session,
        provider_id=2,
        provider_url="",
        name=name,
        description=None,
        image_id=1,
        owner_id=OWNER_ID,
        owner_name="user-1",
        is_public=True,
    )
    assert created.is_ok(), created.info()
    await session.commit()
    public_id = (
        await session.execute(
            text("SELECT public_id FROM core.media WHERE id = :id"), {"id": created.result().id}
        )
    ).scalar_one()
    return created.result().id, public_id


async def _connect(
    user_id: int, cursor: int | None = None, protocol: int = PROTOCOL_VERSION
) -> tuple[SyncConnection, _Client]:
    client = _Client()
    connection = SyncConnection(user_id=user_id, send=client.send)
    started = await connection.start_async(
        hello=SyncHelloRequest(protocol=protocol, schemaVersion=SCHEMA_VERSION, cursor=cursor)
    )
    assert started.is_ok(), started.message()
    return connection, client


async def test_bootstrap_live_changes_and_catch_up(synced: AsyncSession) -> None:
    outer_id, outer = await _playlist(synced, name="Outer")
    _, inner = await _playlist(synced, name="Inner")
    appended = await CorePlaylistAccess.append_playlist_media_async(
        session=synced,
        playlist_id=outer_id,
        entries=[
            NewCorePlaylistEntry(
                media_id=(
                    await synced.execute(
                        text("SELECT id FROM core.media WHERE public_id = :p"), {"p": inner}
                    )
                ).scalar_one(),
                added_at=datetime.now(UTC),
            )
        ],
    )
    assert appended.is_ok(), appended.info()
    library = shared_metadata.tables["core.user_library_media"]
    await synced.execute(insert(library), dict(user_id=OWNER_ID, media_id=outer_id))
    await synced.commit()

    connection, client = await _connect(OWNER_ID)
    try:
        types = [message["type"] for message in client.messages]
        assert types[0] == "welcome" and client.messages[0]["mode"] == "bootstrap"
        assert types[1] == "bootstrap_begin"
        assert client.messages[1]["totals"] == {
            "library": 1,
            "collections": 2,
            "media": 0,
            "albums": 0,
            "artists": 0,
            "likes": 0,
            "bookmarks": 0,
        }
        assert types[-1] == "bootstrap_end"
        rows = {(table, key): value for table, key, value in client.ops()}
        assert rows[("library", outer)]["type"] == "playlist"
        assert rows[("collections", outer)]["summary"]["name"] == "Outer"
        assert [e["publicId"] for e in rows[("collections", outer)]["entries"]] == [inner]
        assert rows[("collections", inner)]["summary"]["name"] == "Inner"

        # A mutation is acknowledged, then its effect arrives through the log.
        start = len(client.messages)
        await connection.mutate_async(
            request=SyncMutateRequest(
                mutationId="m1", name="playlist.rename", args={"publicId": inner, "name": "New"}
            )
        )
        result = client.messages[start]
        assert result["type"] == "mutation_result" and result["ok"] is True
        await client.wait_for(
            lambda m: m["type"] == "changes" and m["cursor"] >= result["cursor"], start=start
        )
        renamed = [v for t, k, v in client.ops(start) if (t, k) == ("collections", inner)]
        assert renamed and renamed[-1]["summary"]["name"] == "New"

        # A REST-style write outside the engine reaches the client too.
        start = len(client.messages)
        await synced.execute(
            delete(library).where(library.c.user_id == OWNER_ID, library.c.media_id == outer_id)
        )
        await synced.commit()
        connection.wake()
        await client.wait_for(lambda m: m["type"] == "changes" and m["ops"], start=start)
        assert ("library", outer, None) in client.ops(start)
        cursor = max(m["cursor"] for m in client.messages if m["type"] == "changes")
    finally:
        await connection.close_async()

    again, resumed = await _connect(OWNER_ID, cursor=cursor)
    try:
        assert resumed.messages[0]["mode"] == "catchup"
        assert resumed.ops() == []
    finally:
        await again.close_async()


async def test_subscribe_and_reject(synced: AsyncSession) -> None:
    _, playlist = await _playlist(synced, name="Shared")
    connection, client = await _connect(OTHER_ID)
    try:
        assert client.messages[1]["totals"] == {
            "library": 0,
            "collections": 0,
            "media": 0,
            "albums": 0,
            "artists": 0,
            "likes": 0,
            "bookmarks": 0,
        }
        start = len(client.messages)
        subscribed = await connection.subscribe_async(
            request=SyncSubscribeRequest(publicIds=[playlist])
        )
        assert subscribed.is_ok(), subscribed.message()
        assert [(t, k) for t, k, _ in client.ops(start)] == [("collections", playlist)]

        start = len(client.messages)
        await connection.mutate_async(
            request=SyncMutateRequest(
                mutationId="x1", name="playlist.rename", args={"publicId": playlist, "name": "No"}
            )
        )
        assert client.messages[start] == {
            "type": "mutation_result",
            "mutationId": "x1",
            "ok": False,
            "cursor": None,
            "error": "SYNC_PLAYLIST_FORBIDDEN",
        }
    finally:
        await connection.close_async()


def test_the_server_accepts_only_the_current_and_previous_protocol(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert is_supported_protocol(PROTOCOL_VERSION)
    assert not is_supported_protocol(PROTOCOL_VERSION + 1)
    monkeypatch.setattr(syncConnection, "PROTOCOL_VERSION", 5)
    assert [v for v in range(8) if is_supported_protocol(v)] == [4, 5]
    monkeypatch.setattr(syncConnection, "PROTOCOL_VERSION", 1)
    assert [v for v in range(4) if is_supported_protocol(v)] == [1]


async def test_a_client_on_the_previous_protocol_keeps_syncing(
    synced: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A server on protocol N serves a client still on N-1 (an APK not yet updated)."""
    monkeypatch.setattr(syncConnection, "PROTOCOL_VERSION", PROTOCOL_VERSION + 1)
    playlist_id, playlist = await _playlist(synced, name="Before")
    library = shared_metadata.tables["core.user_library_media"]
    await synced.execute(insert(library), dict(user_id=OWNER_ID, media_id=playlist_id))
    await synced.commit()
    connection, client = await _connect(OWNER_ID, protocol=PROTOCOL_VERSION)
    try:
        assert client.messages[0] == {
            "type": "welcome",
            "protocol": PROTOCOL_VERSION,
            "schemaVersion": SCHEMA_VERSION,
            "mode": "bootstrap",
        }
        assert connection.protocol == PROTOCOL_VERSION
        assert ("collections", playlist) in [(t, k) for t, k, _ in client.ops()]

        start = len(client.messages)
        await connection.mutate_async(
            request=SyncMutateRequest(
                mutationId="n1",
                name="playlist.rename",
                args={"publicId": playlist, "name": "After"},
            )
        )
        await client.wait_for(
            lambda m: (
                m["type"] == "changes"
                and any(
                    op["key"] == playlist and op["value"]["summary"]["name"] == "After"
                    for op in m["ops"]
                )
            ),
            start=start,
        )
        assert client.messages[start]["ok"] is True
    finally:
        await connection.close_async()


@pytest.mark.parametrize("offset", [-1, 2])
async def test_other_protocols_are_refused(
    synced: AsyncSession, monkeypatch: pytest.MonkeyPatch, offset: int
) -> None:
    """N-2 and N+1 are refused with a code that tells the client to stop retrying."""
    monkeypatch.setattr(syncConnection, "PROTOCOL_VERSION", PROTOCOL_VERSION + 1)
    client = _Client()
    connection = SyncConnection(user_id=OWNER_ID, send=client.send)
    started = await connection.start_async(
        hello=SyncHelloRequest(protocol=PROTOCOL_VERSION + offset, schemaVersion=SCHEMA_VERSION)
    )
    assert started.is_not_ok()
    assert started.message() == PROTOCOL_UNSUPPORTED
    assert client.messages == [
        {"type": "error", "code": PROTOCOL_UNSUPPORTED, "message": "Unsupported protocol"}
    ]


class _PinRow(BaseModel):
    publicId: str
    label: str


class _PinSyncSource(UserTableSyncSource):
    """What a small feature writes: one class over its own core table."""

    name = "pins"
    table = "pins"
    core_table = "sync_test_pin"

    async def rows_async(
        self, session: AsyncSession, user_id: int, keys: list[str] | None
    ) -> Result[dict[str, BaseModel]]:
        query = "SELECT public_id, label FROM core.sync_test_pin WHERE user_id = :user"
        params: dict[str, object] = {"user": user_id}
        if keys is not None:
            query += " AND public_id = ANY(:keys)"
            params["keys"] = keys
        rows = (await session.execute(text(query), params)).all()
        return Result[dict[str, BaseModel]].ok(
            {row[0]: _PinRow(publicId=row[0], label=row[1]) for row in rows}
        )


async def test_a_registered_user_table_syncs_without_engine_changes(
    database: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await database.execute(
        text(
            "CREATE TABLE core.sync_test_pin "
            "(id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, public_id TEXT NOT NULL, label TEXT)"
        )
    )
    await database.execute(
        text("INSERT INTO core.sync_test_pin (user_id, public_id, label) VALUES (1, 'p1', 'Home')")
    )
    await database.commit()
    monkeypatch.setattr(syncRegistry, "_sources", [*SyncRegistry.sources(), _PinSyncSource()])
    await use_sync_engine(database=database, monkeypatch=monkeypatch)

    connection, client = await _connect(OWNER_ID)
    try:
        assert client.messages[1]["totals"]["pins"] == 1
        assert ("pins", "p1", {"publicId": "p1", "label": "Home"}) in client.ops()

        start = len(client.messages)
        await database.execute(
            text(
                "INSERT INTO core.sync_test_pin (user_id, public_id, label) "
                "VALUES (1, 'p2', 'Gym'), (2, 'x', 'Not yours')"
            )
        )
        await database.execute(text("DELETE FROM core.sync_test_pin WHERE public_id = 'p1'"))
        await database.commit()
        connection.wake()
        await client.wait_for(lambda m: m["type"] == "changes" and m["ops"], start=start)
        assert sorted(client.ops(start), key=lambda op: op[1]) == [
            ("pins", "p1", None),
            ("pins", "p2", {"publicId": "p2", "label": "Gym"}),
        ]
    finally:
        await connection.close_async()


async def test_connections_report_metrics(synced: AsyncSession) -> None:
    sync_metrics.reset()
    playlist_id, playlist = await _playlist(synced, name="Counted")
    library = shared_metadata.tables["core.user_library_media"]
    await synced.execute(insert(library), dict(user_id=OWNER_ID, media_id=playlist_id))
    await synced.commit()
    connection, client = await _connect(OWNER_ID)
    try:
        await connection.mutate_async(
            request=SyncMutateRequest(
                mutationId="k1", name="playlist.rename", args={"publicId": playlist, "name": "A"}
            )
        )
        await connection.mutate_async(
            request=SyncMutateRequest(
                mutationId="k2", name="playlist.rename", args={"publicId": playlist, "name": ""}
            )
        )
        await client.wait_for(
            lambda m: m["type"] == "changes" and any(op["value"] for op in m["ops"])
        )
    finally:
        await connection.close_async()
    cursor = max(m["cursor"] for m in client.messages if m["type"] == "changes")
    # A change while the client is away, sent to it as catch-up.
    await synced.execute(
        text(
            "UPDATE core.playlist SET name = 'Offline' "
            "WHERE id = (SELECT id FROM core.media WHERE public_id = :p)"
        ),
        {"p": playlist},
    )
    await synced.commit()
    again, _ = await _connect(OWNER_ID, cursor=cursor)
    await again.close_async()

    metrics = await sync_metrics.snapshot_async(session=synced, open_connections=0)
    assert metrics.is_ok(), metrics.info()
    snapshot = metrics.result()
    assert snapshot.bootstrapSeconds.count == 1
    assert snapshot.bootstrapRows.last == 2
    assert snapshot.catchUpOps.count == 1
    assert snapshot.catchUpOps.last >= 1
    [rename] = snapshot.mutations
    assert rename.name == "playlist.rename"
    assert rename.latencyMs.count == 2
    assert rename.rejections == {"SYNC_PLAYLIST_NAME_REQUIRED": 1}
    assert snapshot.logLength > 0
