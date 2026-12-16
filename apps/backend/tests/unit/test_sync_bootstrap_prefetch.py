"""The bootstrap builds batches ahead of the one it sends, without reordering them."""

import asyncio
from collections.abc import AsyncGenerator, Sequence
from contextlib import asynccontextmanager
from typing import Any, ClassVar

import pytest
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db import db_context
from core.access.syncAccess import SyncAccess, SyncChangeRecord
from core.framework.sync import syncRegistry
from core.framework.sync.syncConnection import BOOTSTRAP_PREFETCH, SyncConnection
from core.framework.sync.syncSource import SyncBatch, SyncContext, SyncSnapshot, SyncSource
from core.responses.sync.syncServerMessages import (
    SyncBootstrapEndMessage,
    SyncBootstrapRowsMessage,
    SyncRowOp,
)
from result import Result, ResultCode

BATCHES = 8


class _Source(SyncSource):
    name: ClassVar[str] = "prefetch"
    tables: ClassVar[tuple[str, ...]] = ("items",)
    watched_tables: ClassVar[tuple[str, ...]] = ()

    def __init__(self, fail_at: int | None = None) -> None:
        self.fail_at = fail_at
        self.running = 0
        self.most_running = 0
        self.started: list[int] = []
        self.cancelled: list[int] = []

    def _batch(self, index: int) -> SyncBatch:
        async def build(_session: AsyncSession) -> Result[list[SyncRowOp]]:
            self.started.append(index)
            self.running += 1
            self.most_running = max(self.most_running, self.running)
            try:
                # Later batches finish first, so any reordering would show.
                await asyncio.sleep(0.001 * (BATCHES - index))
            except asyncio.CancelledError:
                self.cancelled.append(index)
                raise
            finally:
                self.running -= 1
            if index == self.fail_at:
                return Result[list[SyncRowOp]](code=ResultCode.GENERAL_ERROR, message="X")
            return Result[list[SyncRowOp]].ok(
                [SyncRowOp(table="items", key=str(index), value={"index": index})]
            )

        return SyncBatch(count=1, build=build)

    async def snapshot_async(
        self, session: AsyncSession, context: SyncContext
    ) -> Result[SyncSnapshot]:
        return Result[SyncSnapshot].ok(
            SyncSnapshot(
                totals={"items": BATCHES}, batches=[self._batch(i) for i in range(BATCHES)]
            )
        )

    async def changes_async(
        self, session: AsyncSession, context: SyncContext, changes: Sequence[SyncChangeRecord]
    ) -> Result[list[SyncRowOp]]:
        return Result[list[SyncRowOp]].ok([])


@asynccontextmanager
async def _session() -> AsyncGenerator[Any]:
    yield object()


async def _bounds(session: AsyncSession) -> Result[tuple[int, int]]:
    return Result[tuple[int, int]].ok((0, 42))


async def _bootstrap(
    monkeypatch: pytest.MonkeyPatch, source: _Source
) -> tuple[ResultCode, list[BaseModel]]:
    monkeypatch.setattr(syncRegistry, "_sources", [source])
    monkeypatch.setattr(syncRegistry, "_loaded", True)
    monkeypatch.setattr(db_context, "session_scope_async", _session, raising=False)
    monkeypatch.setattr(SyncAccess, "log_bounds_async", _bounds)
    sent: list[BaseModel] = []

    async def send(message: BaseModel) -> None:
        sent.append(message)

    connection = SyncConnection(user_id=1, send=send)
    return await connection._bootstrap_async(), sent  # pyright: ignore[reportPrivateUsage]


async def test_batches_build_ahead_and_arrive_in_order(monkeypatch: pytest.MonkeyPatch) -> None:
    source = _Source()
    result, sent = await _bootstrap(monkeypatch=monkeypatch, source=source)

    assert result.is_ok()
    rows = [m for m in sent if isinstance(m, SyncBootstrapRowsMessage)]
    assert [m.ops[0].key for m in rows] == [str(i) for i in range(BATCHES)]
    assert [m.sent for m in rows] == list(range(1, BATCHES + 1))
    assert isinstance(sent[-1], SyncBootstrapEndMessage)
    assert sent[-1].cursor == 42
    assert source.most_running == BOOTSTRAP_PREFETCH + 1


async def test_a_failed_batch_stops_the_bootstrap_and_cancels_the_rest(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    source = _Source(fail_at=2)
    result, sent = await _bootstrap(monkeypatch=monkeypatch, source=source)

    assert result.is_not_ok()
    rows = [m for m in sent if isinstance(m, SyncBootstrapRowsMessage)]
    assert [m.ops[0].key for m in rows] == ["0", "1"]
    assert not any(isinstance(m, SyncBootstrapEndMessage) for m in sent)
    assert max(source.started) <= 2 + BOOTSTRAP_PREFETCH
    assert source.running == 0
