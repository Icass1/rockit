"""A ready-made source for the common case: one client table mirroring per-user rows.

Use it when every client row comes from one core table that has the owning user's
id and the row's public key as columns (pins, likes, settings and the like)::

    class PinSyncSource(UserTableSyncSource):
        name = "pins"
        table = "pins"
        core_table = "user_pin"

        async def rows_async(self, session, user_id, keys):
            return await Pins.sync_rows_async(session=session, user_id=user_id, keys=keys)

    register_sync_source(PinSyncSource())

Adding the row model, a ``defineSyncTable`` on the client and regenerating DTOs is
all the rest a feature needs.
"""

from abc import abstractmethod
from collections.abc import Sequence
from typing import ClassVar

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.syncAccess import SyncChangeRecord
from core.framework.sync.syncSource import SyncContext, SyncSnapshot, SyncSource, ready_batch
from core.responses.sync.syncServerMessages import SyncRowOp
from logger import getLogger
from result import Result

logger = getLogger(__name__)

BOOTSTRAP_BATCH_SIZE = 500


class UserTableSyncSource(SyncSource):
    # The client table.
    table: ClassVar[str]
    # The core table each client row comes from; it must hold both columns below.
    core_table: ClassVar[str]
    user_column: ClassVar[str] = "user_id"
    key_column: ClassVar[str] = "public_id"

    def __init_subclass__(cls) -> None:
        super().__init_subclass__()
        if "table" in cls.__dict__:
            cls.tables = (cls.table,)
        if "core_table" in cls.__dict__:
            cls.watched_tables = (cls.core_table,)

    @abstractmethod
    async def rows_async(
        self, session: AsyncSession, user_id: int, keys: list[str] | None
    ) -> Result[dict[str, BaseModel]]:
        """The user's rows by key: those in ``keys``, or every one when it is None.

        A requested key missing from the answer is deleted on the client.
        """

    async def snapshot_async(
        self, session: AsyncSession, context: SyncContext
    ) -> Result[SyncSnapshot]:
        rows = await self.rows_async(session=session, user_id=context.user_id, keys=None)
        if rows.is_not_ok():
            logger.error(f"Could not read {self.name} rows. {rows.info()}")
            return Result[SyncSnapshot].from_result(rows)
        ops = self._puts(rows=rows.result())
        return Result[SyncSnapshot].ok(
            SyncSnapshot(
                totals={self.table: len(ops)},
                batches=[
                    ready_batch(ops=ops[start : start + BOOTSTRAP_BATCH_SIZE])
                    for start in range(0, len(ops), BOOTSTRAP_BATCH_SIZE)
                ],
            )
        )

    async def changes_async(
        self, session: AsyncSession, context: SyncContext, changes: Sequence[SyncChangeRecord]
    ) -> Result[list[SyncRowOp]]:
        touched: dict[str, None] = {}
        for change in changes:
            for row in (change.row_data, change.old_data):
                if row is None or row.get(self.user_column) != context.user_id:
                    continue
                key = row.get(self.key_column)
                if isinstance(key, str):
                    touched[key] = None
        if not touched:
            return Result[list[SyncRowOp]].ok([])
        keys = list(touched)
        rows = await self.rows_async(session=session, user_id=context.user_id, keys=keys)
        if rows.is_not_ok():
            logger.error(f"Could not read changed {self.name} rows. {rows.info()}")
            return Result[list[SyncRowOp]].from_result(rows)
        found = rows.result()
        ops = self._puts(rows={key: found[key] for key in keys if key in found})
        ops.extend(
            SyncRowOp(table=self.table, key=key, value=None) for key in keys if key not in found
        )
        return Result[list[SyncRowOp]].ok(ops)

    def _puts(self, rows: dict[str, BaseModel]) -> list[SyncRowOp]:
        return [
            SyncRowOp(table=self.table, key=key, value=row.model_dump(mode="json"))
            for key, row in rows.items()
        ]
