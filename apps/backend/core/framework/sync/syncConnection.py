"""One client's sync session: bootstrap or catch-up, then live changes and mutations."""

import asyncio
from collections.abc import Awaitable, Callable, Sequence

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db import db_context
from core.access.syncAccess import SyncAccess, SyncChangeRecord, SyncMediaRef
from core.framework.sync.syncImpact import SyncImpactResolver
from core.framework.sync.syncMutations import SyncMutations
from core.framework.sync.syncRows import (
    COLLECTIONS_TABLE,
    LIBRARY_TABLE,
    MEDIA_TABLE,
    SyncRows,
    table_of,
)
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

PROTOCOL_VERSION = 1
# Bump when a row shape changes: clients on another version re-bootstrap.
SCHEMA_VERSION = 1

CHANGES_PAGE_SIZE = 2000
ROWS_CHUNK_SIZE = 200
LIBRARY_CHUNK_SIZE = 1000
MAX_SUBSCRIPTIONS = 200
# Notifications drive delivery; this poll only covers a lost LISTEN connection.
FALLBACK_POLL_SECONDS = 30.0
# Lets a burst of commits arrive as one batch.
WAKE_DEBOUNCE_SECONDS = 0.05

SendMessage = Callable[[BaseModel], Awaitable[None]]


class SyncConnection:
    def __init__(self, user_id: int, send: SendMessage) -> None:
        self.user_id: int = user_id
        self._send_raw: SendMessage = send
        self._send_lock: asyncio.Lock = asyncio.Lock()
        # Serializes reads of the log so ops reach the client in cursor order.
        self._work_lock: asyncio.Lock = asyncio.Lock()
        self._wake: asyncio.Event = asyncio.Event()
        self._cursor: int = 0
        self._sent_cursor: int = 0
        self._ack_cursor: int = 0
        self._subscriptions: set[str] = set()
        self._live_task: asyncio.Task[None] | None = None

    async def _send(self, message: BaseModel) -> None:
        async with self._send_lock:
            await self._send_raw(message)

    def wake(self) -> None:
        """Ask the connection to read new changes from the log."""
        self._wake.set()

    async def start_async(self, hello: SyncHelloRequest) -> ResultCode:
        """Answer hello, bring the client up to date and start following the log."""
        if hello.protocol != PROTOCOL_VERSION:
            logger.warning(f"Sync client uses unsupported protocol {hello.protocol}")
            await self._send(
                SyncErrorMessage(code="SYNC_PROTOCOL_UNSUPPORTED", message="Unsupported protocol")
            )
            return ResultCode(code=ResultCode.BAD_REQUEST, message="Unsupported protocol")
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
                protocol=PROTOCOL_VERSION,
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
        caught_up = await self._catch_up_async()
        if caught_up.is_not_ok():
            logger.error(f"Sync catch-up failed. {caught_up.info()}")
            return caught_up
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
            async with db_context.session_scope_async() as session:
                # Read the cursor first: anything committed later is replayed by catch-up.
                bounds = await SyncAccess.log_bounds_async(session=session)
                if bounds.is_not_ok():
                    logger.error(f"Could not read the sync log bounds. {bounds.info()}")
                    return ResultCode(code=bounds.code(), message=bounds.message())
                start_cursor = bounds.result()[1]
                library = await SyncAccess.library_async(session=session, user_id=self.user_id)
                if library.is_not_ok():
                    logger.error(f"Could not read the library. {library.info()}")
                    return ResultCode(code=library.code(), message=library.message())
                graph = await self._graph_async(
                    session=session, root_ids=[entry.media.id for entry in library.result()]
                )
                if graph.is_not_ok():
                    logger.error(f"Could not read the synced graph. {graph.info()}")
                    return ResultCode(code=graph.code(), message=graph.message())
            refs = sorted(
                (ref for ref in graph.result() if table_of(ref.media_type_key) is not None),
                key=lambda ref: table_of(ref.media_type_key) != COLLECTIONS_TABLE,
            )
            totals: dict[str, int] = {
                LIBRARY_TABLE: len(library.result()),
                COLLECTIONS_TABLE: sum(
                    1 for ref in refs if table_of(ref.media_type_key) == COLLECTIONS_TABLE
                ),
                MEDIA_TABLE: sum(1 for ref in refs if table_of(ref.media_type_key) == MEDIA_TABLE),
            }
            await self._send(SyncBootstrapBeginMessage(totals=totals))
            sent = 0
            entries = library.result()
            for start in range(0, len(entries), LIBRARY_CHUNK_SIZE):
                chunk = entries[start : start + LIBRARY_CHUNK_SIZE]
                sent += len(chunk)
                await self._send(
                    SyncBootstrapRowsMessage(
                        ops=[SyncRows.library_op(record=entry) for entry in chunk], sent=sent
                    )
                )
            for start in range(0, len(refs), ROWS_CHUNK_SIZE):
                chunk = refs[start : start + ROWS_CHUNK_SIZE]
                async with db_context.session_scope_async() as session:
                    ops = await SyncRows.entity_ops_async(
                        session=session, user_id=self.user_id, refs=chunk
                    )
                if ops.is_not_ok():
                    logger.error(f"Could not build bootstrap rows. {ops.info()}")
                    return ResultCode(code=ops.code(), message=ops.message())
                sent += len(chunk)
                await self._send(SyncBootstrapRowsMessage(ops=ops.result(), sent=sent))
            await self._send(SyncBootstrapEndMessage(cursor=start_cursor))
            self._cursor = self._sent_cursor = start_cursor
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
                self._cursor = cursor
                if len(page) < CHANGES_PAGE_SIZE:
                    await self._flush_ack_async()
                    return ResultCode(code=ResultCode.OK, message="OK")

    async def _flush_ack_async(self) -> None:
        """Move the client's cursor to a mutation acknowledgement already passed."""
        if self._sent_cursor < self._ack_cursor <= self._cursor:
            await self._send(SyncChangesMessage(cursor=self._cursor, ops=[]))
            self._sent_cursor = self._cursor

    async def _graph_async(
        self, session: AsyncSession, root_ids: list[int]
    ) -> Result[list[SyncMediaRef]]:
        """Everything this connection keeps: the library and subscriptions, deeply."""
        roots = set(root_ids)
        if self._subscriptions:
            subscribed = await SyncAccess.media_refs_async(
                session=session, public_ids=list(self._subscriptions)
            )
            if subscribed.is_not_ok():
                logger.error(f"Could not resolve subscriptions. {subscribed.info()}")
                return Result[list[SyncMediaRef]].from_result(subscribed)
            roots.update(ref.id for ref in subscribed.result())
        return await SyncAccess.graph_async(
            session=session, user_id=self.user_id, root_ids=list(roots)
        )

    async def _ops_for_changes_async(
        self, session: AsyncSession, changes: Sequence[SyncChangeRecord]
    ) -> Result[list[SyncRowOp]]:
        impact_result = await SyncImpactResolver.resolve_async(
            session=session, user_id=self.user_id, changes=changes
        )
        if impact_result.is_not_ok():
            logger.error(f"Could not resolve change impact. {impact_result.info()}")
            return Result[list[SyncRowOp]].from_result(impact_result)
        impact = impact_result.result()
        if impact.is_empty():
            return Result[list[SyncRowOp]].ok([])
        library = await SyncAccess.library_async(session=session, user_id=self.user_id)
        if library.is_not_ok():
            logger.error(f"Could not read the library. {library.info()}")
            return Result[list[SyncRowOp]].from_result(library)
        library_by_id = {entry.media.id: entry for entry in library.result()}
        graph = await self._graph_async(session=session, root_ids=list(library_by_id))
        if graph.is_not_ok():
            logger.error(f"Could not read the synced graph. {graph.info()}")
            return Result[list[SyncRowOp]].from_result(graph)
        held = {ref.id: ref for ref in graph.result()}

        ops: list[SyncRowOp] = []
        removed = [media_id for media_id in impact.library if media_id not in library_by_id]
        removed_refs = await SyncAccess.media_refs_async(session=session, ids=removed)
        if removed_refs.is_not_ok():
            logger.error(f"Could not resolve removed library media. {removed_refs.info()}")
            return Result[list[SyncRowOp]].from_result(removed_refs)
        ops.extend(
            SyncRowOp(table=LIBRARY_TABLE, key=ref.public_id, value=None)
            for ref in removed_refs.result()
        )
        ops.extend(
            SyncRows.library_op(record=library_by_id[media_id])
            for media_id in impact.library
            if media_id in library_by_id
        )

        to_build: dict[int, SyncMediaRef] = {
            media_id: held[media_id]
            for media_id in impact.entities | impact.library
            if media_id in held
        }
        linked = [media_id for media_id in impact.linked if media_id in held]
        if linked:
            subtree = await SyncAccess.graph_async(
                session=session, user_id=self.user_id, root_ids=linked
            )
            if subtree.is_not_ok():
                logger.error(f"Could not read linked media. {subtree.info()}")
                return Result[list[SyncRowOp]].from_result(subtree)
            to_build.update({ref.id: ref for ref in subtree.result()})
        # A library item the user can no longer see (e.g. a playlist made private).
        hidden = [
            library_by_id[media_id].media
            for media_id in impact.entities
            if media_id in library_by_id and media_id not in held
        ]
        for ref in hidden:
            table = table_of(ref.media_type_key)
            if table is not None:
                ops.append(SyncRowOp(table=table, key=ref.public_id, value=None))

        refs = list(to_build.values())
        for start in range(0, len(refs), ROWS_CHUNK_SIZE):
            built = await SyncRows.entity_ops_async(
                session=session, user_id=self.user_id, refs=refs[start : start + ROWS_CHUNK_SIZE]
            )
            if built.is_not_ok():
                logger.error(f"Could not build changed rows. {built.info()}")
                return Result[list[SyncRowOp]].from_result(built)
            ops.extend(built.result())
        return Result[list[SyncRowOp]].ok(ops)

    async def _send_rows_async(self, public_ids: list[str], deep: bool) -> ResultCode:
        """Send rows outside the log, at the current cursor."""
        async with self._work_lock:
            async with db_context.session_scope_async() as session:
                found = await SyncAccess.media_refs_async(session=session, public_ids=public_ids)
                if found.is_not_ok():
                    logger.error(f"Could not resolve requested media. {found.info()}")
                    return ResultCode(code=found.code(), message=found.message())
                refs = found.result()
                if deep:
                    graph = await SyncAccess.graph_async(
                        session=session, user_id=self.user_id, root_ids=[ref.id for ref in refs]
                    )
                    if graph.is_not_ok():
                        logger.error(f"Could not read requested media. {graph.info()}")
                        return ResultCode(code=graph.code(), message=graph.message())
                    refs = graph.result()
                ops: list[SyncRowOp] = []
                for start in range(0, len(refs), ROWS_CHUNK_SIZE):
                    built = await SyncRows.entity_ops_async(
                        session=session,
                        user_id=self.user_id,
                        refs=refs[start : start + ROWS_CHUNK_SIZE],
                    )
                    if built.is_not_ok():
                        logger.error(f"Could not build requested rows. {built.info()}")
                        return ResultCode(code=built.code(), message=built.message())
                    ops.extend(built.result())
            known = {ref.public_id for ref in found.result()}
            ops.extend(
                SyncRowOp(table=MEDIA_TABLE, key=public_id, value=None)
                for public_id in public_ids
                if public_id not in known
            )
            await self._send(SyncChangesMessage(cursor=self._sent_cursor, ops=ops))
        return ResultCode(code=ResultCode.OK, message="OK")

    async def subscribe_async(self, request: SyncSubscribeRequest) -> ResultCode:
        """Keep media outside the library in sync and send them now."""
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
        return await self._send_rows_async(
            public_ids=request.publicIds[:ROWS_CHUNK_SIZE], deep=False
        )

    async def mutate_async(self, request: SyncMutateRequest) -> None:
        """Run a mutation, then tell the client where its effect is in the log."""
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
        await self._send(
            SyncMutationResultMessage(mutationId=request.mutationId, ok=True, cursor=cursor)
        )
        self.wake()
