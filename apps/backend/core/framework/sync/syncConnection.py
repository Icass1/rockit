"""One client's sync session: bootstrap or catch-up, then live changes and mutations.

The connection only moves rows; what the rows are is up to the registered sources.
"""

import asyncio
import time
from collections import deque
from collections.abc import Awaitable, Callable, Sequence

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db import db_context
from core.access.syncAccess import SyncAccess, SyncChangeRecord
from core.framework.sync.syncMetrics import sync_metrics
from core.framework.sync.syncMutations import SyncMutations
from core.framework.sync.syncRegistry import SCHEMA_VERSION, SyncRegistry
from core.framework.sync.syncSource import SyncBatch, SyncContext, SyncSnapshot, SyncSource
from core.requests.sync.syncClientMessages import (
    SyncFetchRequest,
    SyncHelloRequest,
    SyncMutateRequest,
    SyncSubscribeRequest,
    SyncUnsubscribeRequest,
)
from core.responses.sync.syncServerMessages import (
    SyncBootstrapBeginMessage,
    SyncBootstrapEndMessage,
    SyncBootstrapRowsMessage,
    SyncChangesMessage,
    SyncErrorMessage,
    SyncMutationResultMessage,
    SyncRowOp,
    SyncWelcomeMessage,
)
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)

# The protocol this server speaks. When it changes, the server keeps accepting the
# previous version for one release, so clients that update later (the APK) keep
# working while a deploy rolls out. Branch on ``SyncConnection.protocol`` where a
# message differs between the two.
PROTOCOL_VERSION = 1
PROTOCOL_UNSUPPORTED = "SYNC_PROTOCOL_UNSUPPORTED"

CHANGES_PAGE_SIZE = 2000
# Bootstrap batches built ahead of the one being sent.
BOOTSTRAP_PREFETCH = 2
FETCH_LIMIT = 200
MAX_SUBSCRIPTIONS = 200
# Notifications drive delivery; this poll only covers a lost LISTEN connection.
FALLBACK_POLL_SECONDS = 30.0
# Lets a burst of commits arrive as one batch.
WAKE_DEBOUNCE_SECONDS = 0.05

SendMessage = Callable[[BaseModel], Awaitable[None]]


async def _build_batch(batch: SyncBatch) -> Result[list[SyncRowOp]]:
    """Build one bootstrap batch in its own session."""
    async with db_context.session_scope_async() as session:
        return await batch.build(session)


def is_supported_protocol(version: int) -> bool:
    """Whether a client on ``version`` may connect: the current or the previous one."""
    return max(1, PROTOCOL_VERSION - 1) <= version <= PROTOCOL_VERSION


class SyncConnection:
    def __init__(self, user_id: int, send: SendMessage) -> None:
        self.user_id: int = user_id
        self.protocol: int = PROTOCOL_VERSION
        self._send_raw: SendMessage = send
        self._send_lock: asyncio.Lock = asyncio.Lock()
        # Serializes reads of the log so ops reach the client in cursor order.
        self._work_lock: asyncio.Lock = asyncio.Lock()
        # Runs the client's mutations one at a time, in the order they arrived:
        # a later one may depend on an earlier one (create, then add to it), as
        # in a burst or an outbox resent after a reconnect. The lock is FIFO.
        self._mutation_lock: asyncio.Lock = asyncio.Lock()
        self._wake: asyncio.Event = asyncio.Event()
        self._cursor: int = 0
        self._sent_cursor: int = 0
        self._ack_cursor: int = 0
        self._subscriptions: set[str] = set()
        self._live_task: asyncio.Task[None] | None = None
        # Row ops sent in changes messages, for the catch-up metric.
        self._ops_sent: int = 0

    def _context(self) -> SyncContext:
        return SyncContext(user_id=self.user_id, subscriptions=frozenset(self._subscriptions))

    async def _send(self, message: BaseModel) -> None:
        async with self._send_lock:
            await self._send_raw(message)

    def wake(self) -> None:
        """Ask the connection to read new changes from the log."""
        self._wake.set()

    async def start_async(self, hello: SyncHelloRequest) -> ResultCode:
        """Answer hello, bring the client up to date and start following the log."""
        if not is_supported_protocol(hello.protocol):
            logger.warning(f"Sync client uses unsupported protocol {hello.protocol}")
            await self._send(
                SyncErrorMessage(code=PROTOCOL_UNSUPPORTED, message="Unsupported protocol")
            )
            return ResultCode(code=ResultCode.BAD_REQUEST, message=PROTOCOL_UNSUPPORTED)
        # Answer in the client's version, so it can tell which one is spoken.
        self.protocol = hello.protocol
        self._subscriptions = set(hello.subscriptions[:MAX_SUBSCRIPTIONS])
        async with db_context.session_scope_async() as session:
            bounds = await SyncAccess.log_bounds_async(session=session)
        if bounds.is_not_ok():
            logger.error(f"Could not read the sync log bounds. {bounds.info()}")
            return ResultCode(code=bounds.code(), message=bounds.message())
        min_seq, max_seq = bounds.result()
        cursor = hello.cursor
        bootstrap = (
            cursor is None
            or hello.schemaVersion != SCHEMA_VERSION
            or cursor > max_seq
            or (min_seq > 0 and cursor < min_seq - 1)
        )
        await self._send(
            SyncWelcomeMessage(
                protocol=self.protocol,
                schemaVersion=SCHEMA_VERSION,
                mode="bootstrap" if bootstrap else "catchup",
            )
        )
        if bootstrap or cursor is None:
            started = await self._bootstrap_async()
            if started.is_not_ok():
                logger.error(f"Sync bootstrap failed. {started.info()}")
                return started
        else:
            self._cursor = self._sent_cursor = cursor
        ops_before = self._ops_sent
        caught_up = await self._catch_up_async()
        if caught_up.is_not_ok():
            logger.error(f"Sync catch-up failed. {caught_up.info()}")
            return caught_up
        if not bootstrap:
            sync_metrics.record_catch_up(user_id=self.user_id, ops=self._ops_sent - ops_before)
        self._live_task = asyncio.create_task(self._follow_async(), name="Sync connection")
        return ResultCode(code=ResultCode.OK, message="OK")

    async def close_async(self) -> None:
        """Stop following the log."""
        if self._live_task is None:
            return
        self._live_task.cancel()
        try:
            await self._live_task
        except asyncio.CancelledError:
            pass

    async def _follow_async(self) -> None:
        while True:
            try:
                await asyncio.wait_for(self._wake.wait(), timeout=FALLBACK_POLL_SECONDS)
            except TimeoutError:
                pass
            self._wake.clear()
            await asyncio.sleep(WAKE_DEBOUNCE_SECONDS)
            result = await self._catch_up_async()
            if result.is_not_ok():
                logger.error(f"Sync live update failed; retrying later. {result.info()}")

    async def _bootstrap_async(self) -> ResultCode:
        async with self._work_lock:
            context = self._context()
            snapshots: list[tuple[SyncSource, SyncSnapshot]] = []
            async with db_context.session_scope_async() as session:
                # Read the cursor first: anything committed later is replayed by catch-up.
                bounds = await SyncAccess.log_bounds_async(session=session)
                if bounds.is_not_ok():
                    logger.error(f"Could not read the sync log bounds. {bounds.info()}")
                    return ResultCode(code=bounds.code(), message=bounds.message())
                start_cursor = bounds.result()[1]
                for source in SyncRegistry.sources():
                    snapshot = await source.snapshot_async(session=session, context=context)
                    if snapshot.is_not_ok():
                        logger.error(
                            f"Could not plan the {source.name} bootstrap. {snapshot.info()}"
                        )
                        return ResultCode(code=snapshot.code(), message=snapshot.message())
                    snapshots.append((source, snapshot.result()))
            totals: dict[str, int] = {}
            for source, snapshot in snapshots:
                totals.update({table: 0 for table in source.tables})
                totals.update(snapshot.totals)
            await self._send(SyncBootstrapBeginMessage(totals=totals))
            started = time.perf_counter()
            sent = 0
            planned = [
                (source, batch) for source, snapshot in snapshots for batch in snapshot.batches
            ]
            # Up to BOOTSTRAP_PREFETCH batches build ahead of the one being sent, each
            # in its own session, so their queries overlap the work on the others.
            building: deque[asyncio.Task[Result[list[SyncRowOp]]]] = deque()
            try:
                for index, (source, batch) in enumerate(planned):
                    while len(building) <= BOOTSTRAP_PREFETCH and index + len(building) < len(
                        planned
                    ):
                        building.append(
                            asyncio.create_task(_build_batch(planned[index + len(building)][1]))
                        )
                    ops = await building.popleft()
                    if ops.is_not_ok():
                        logger.error(f"Could not build {source.name} bootstrap rows. {ops.info()}")
                        return ResultCode(code=ops.code(), message=ops.message())
                    sent += batch.count
                    await self._send(SyncBootstrapRowsMessage(ops=ops.result(), sent=sent))
            finally:
                for task in building:
                    task.cancel()
                await asyncio.gather(*building, return_exceptions=True)
            await self._send(SyncBootstrapEndMessage(cursor=start_cursor))
            self._cursor = self._sent_cursor = start_cursor
            sync_metrics.record_bootstrap(
                user_id=self.user_id, seconds=time.perf_counter() - started, rows=sent
            )
        return ResultCode(code=ResultCode.OK, message="OK")

    async def _catch_up_async(self) -> ResultCode:
        """Send every change after the cursor that alters this user's rows."""
        async with self._work_lock:
            while True:
                async with db_context.session_scope_async() as session:
                    changes = await SyncAccess.changes_since_async(
                        session=session, after_seq=self._cursor, limit=CHANGES_PAGE_SIZE
                    )
                    if changes.is_not_ok():
                        logger.error(f"Could not read the sync log. {changes.info()}")
                        return ResultCode(code=changes.code(), message=changes.message())
                    page = changes.result()
                    if not page:
                        await self._flush_ack_async()
                        return ResultCode(code=ResultCode.OK, message="OK")
                    ops = await self._ops_for_changes_async(session=session, changes=page)
                if ops.is_not_ok():
                    logger.error(f"Could not resolve sync changes. {ops.info()}")
                    return ResultCode(code=ops.code(), message=ops.message())
                cursor = page[-1].seq
                # Unrelated changes only move the cursor; send them when a mutation
                # acknowledgement waits on that position.
                if ops.result() or self._sent_cursor < self._ack_cursor <= cursor:
                    await self._send(SyncChangesMessage(cursor=cursor, ops=ops.result()))
                    self._sent_cursor = cursor
                    self._ops_sent += len(ops.result())
                self._cursor = cursor
                if len(page) < CHANGES_PAGE_SIZE:
                    await self._flush_ack_async()
                    return ResultCode(code=ResultCode.OK, message="OK")

    async def _flush_ack_async(self) -> None:
        """Move the client's cursor to a mutation acknowledgement already passed."""
        if self._sent_cursor < self._ack_cursor <= self._cursor:
            await self._send(SyncChangesMessage(cursor=self._cursor, ops=[]))
            self._sent_cursor = self._cursor

    async def _ops_for_changes_async(
        self, session: AsyncSession, changes: Sequence[SyncChangeRecord]
    ) -> Result[list[SyncRowOp]]:
        """Hand each source the changes to the tables it watches."""
        context = self._context()
        ops: list[SyncRowOp] = []
        for source in SyncRegistry.sources():
            watched = set(source.watched_tables)
            relevant = [change for change in changes if change.table_name in watched]
            if not relevant:
                continue
            source_ops = await source.changes_async(
                session=session, context=context, changes=relevant
            )
            if source_ops.is_not_ok():
                logger.error(f"Could not resolve {source.name} changes. {source_ops.info()}")
                return source_ops
            ops.extend(source_ops.result())
        return Result[list[SyncRowOp]].ok(ops)

    async def _send_rows_async(self, public_ids: list[str], deep: bool) -> ResultCode:
        """Send rows outside the log, at the current cursor."""
        async with self._work_lock:
            context = self._context()
            ops: list[SyncRowOp] = []
            async with db_context.session_scope_async() as session:
                for source in SyncRegistry.sources():
                    rows = await source.rows_for_ids_async(
                        session=session, context=context, public_ids=public_ids, deep=deep
                    )
                    if rows.is_not_ok():
                        logger.error(f"Could not read requested {source.name} rows. {rows.info()}")
                        return ResultCode(code=rows.code(), message=rows.message())
                    ops.extend(rows.result())
            await self._send(SyncChangesMessage(cursor=self._sent_cursor, ops=ops))
        return ResultCode(code=ResultCode.OK, message="OK")

    async def subscribe_async(self, request: SyncSubscribeRequest) -> ResultCode:
        """Keep rows outside the user's own data (e.g. an album being viewed) in sync."""
        room = MAX_SUBSCRIPTIONS - len(self._subscriptions)
        added = [pid for pid in request.publicIds if pid not in self._subscriptions][:room]
        if not added:
            return ResultCode(code=ResultCode.OK, message="OK")
        self._subscriptions.update(added)
        return await self._send_rows_async(public_ids=added, deep=True)

    def unsubscribe(self, request: SyncUnsubscribeRequest) -> None:
        """Stop keeping media in sync; the client forgets rows it no longer reaches."""
        self._subscriptions.difference_update(request.publicIds)

    async def fetch_async(self, request: SyncFetchRequest) -> ResultCode:
        """Send rows the client references but is missing."""
        return await self._send_rows_async(public_ids=request.publicIds[:FETCH_LIMIT], deep=False)

    async def mutate_async(self, request: SyncMutateRequest) -> None:
        """Run a mutation, then tell the client where its effect is in the log."""
        async with self._mutation_lock:
            started = time.perf_counter()
            async with db_context.session_scope_async() as session:
                result = await SyncMutations.run_async(
                    session=session,
                    user_id=self.user_id,
                    mutation_id=request.mutationId,
                    name=request.name,
                    args=request.args,
                )
                if result.is_not_ok():
                    await session.rollback()
        if result.is_not_ok():
            logger.warning(f"Sync mutation {request.name} rejected. {result.info()}")
            sync_metrics.record_mutation(
                name=request.name,
                milliseconds=(time.perf_counter() - started) * 1000,
                error=result.message(),
            )
            await self._send(
                SyncMutationResultMessage(
                    mutationId=request.mutationId, ok=False, error=result.message()
                )
            )
            return
        async with db_context.session_scope_async() as session:
            bounds = await SyncAccess.log_bounds_async(session=session)
        if bounds.is_not_ok():
            logger.error(f"Could not read the sync log after a mutation. {bounds.info()}")
            cursor = self._cursor
        else:
            cursor = bounds.result()[1]
        self._ack_cursor = max(self._ack_cursor, cursor)
        sync_metrics.record_mutation(
            name=request.name, milliseconds=(time.perf_counter() - started) * 1000, error=None
        )
        await self._send(
            SyncMutationResultMessage(mutationId=request.mutationId, ok=True, cursor=cursor)
        )
        self.wake()
