"""What a feature implements to put its data on every client: a sync source.

A source owns one or more client tables. The engine asks it for a snapshot when a
client bootstraps, hands it the change-log rows of the core tables it watches as
they are committed, and forwards fetches and subscriptions. The engine itself knows
nothing about what the rows contain.

Register a source with ``register_sync_source`` in a module under
``core.framework.sync.features`` (loaded automatically) or in a provider package.
"""

from abc import ABC, abstractmethod
from collections.abc import Awaitable, Callable, Sequence
from dataclasses import dataclass, field
from typing import ClassVar

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.syncAccess import SyncChangeRecord
from core.responses.sync.syncServerMessages import SyncRowOp
from result import Result


@dataclass(frozen=True)
class SyncContext:
    """The connection a source works for."""

    user_id: int
    # Public ids the client asked to keep in sync beyond its own data.
    subscriptions: frozenset[str] = frozenset()


SyncBatchBuilder = Callable[[AsyncSession], Awaitable[Result[list[SyncRowOp]]]]


@dataclass(frozen=True)
class SyncBatch:
    """A chunk of bootstrap rows, built in its own session when the engine sends it.

    ``count`` is how many rows of ``SyncSnapshot.totals`` the batch covers, which is
    what the client's progress bar counts.
    """

    count: int
    build: SyncBatchBuilder


@dataclass(frozen=True)
class SyncSnapshot:
    """Everything a bootstrap sends from one source."""

    totals: dict[str, int] = field(default_factory=lambda: dict[str, int]())
    batches: list[SyncBatch] = field(default_factory=lambda: list[SyncBatch]())


def ready_batch(ops: list[SyncRowOp], count: int | None = None) -> SyncBatch:
    """A batch whose rows are already built."""

    async def build(_session: AsyncSession) -> Result[list[SyncRowOp]]:
        return Result[list[SyncRowOp]].ok(ops)

    return SyncBatch(count=len(ops) if count is None else count, build=build)


class SyncSource(ABC):
    # Shown in logs.
    name: ClassVar[str]
    # Client tables this source writes; no two sources share a table.
    tables: ClassVar[tuple[str, ...]]
    # Core tables whose changes can alter those rows; the engine installs their triggers.
    watched_tables: ClassVar[tuple[str, ...]]

    @abstractmethod
    async def snapshot_async(
        self, session: AsyncSession, context: SyncContext
    ) -> Result[SyncSnapshot]:
        """Plan a bootstrap: the row totals per table and the batches that build them."""

    @abstractmethod
    async def changes_async(
        self, session: AsyncSession, context: SyncContext, changes: Sequence[SyncChangeRecord]
    ) -> Result[list[SyncRowOp]]:
        """Rows that changes to the watched tables alter for this user.

        ``changes`` only holds rows of ``watched_tables``. Return puts for new or
        changed rows, deletes (``value=None``) for rows the user no longer has, and
        nothing for changes that do not concern the user.
        """

    async def rows_for_ids_async(
        self, session: AsyncSession, context: SyncContext, public_ids: list[str], deep: bool
    ) -> Result[list[SyncRowOp]]:
        """Rows the client asked for by public id: ``fetch``, or ``subscribe`` when deep.

        A deep request also wants everything the rows contain. Sources whose rows
        are never fetched or subscribed to keep this default.
        """
        return Result[list[SyncRowOp]].ok([])
