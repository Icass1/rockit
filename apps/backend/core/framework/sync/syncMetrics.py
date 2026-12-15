"""Counters of the sync engine on this server process, for logs and the admin API.

Connections report what they did; ``SyncMetrics.snapshot_async`` adds the change
log's length and returns everything as one response. The counters live in memory
and start over when the process restarts.
"""

from collections import defaultdict
from dataclasses import dataclass, field
from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.syncAccess import SyncAccess
from core.responses.sync.syncMetricsResponse import (
    SyncMetricsResponse,
    SyncMetricSummary,
    SyncMutationMetrics,
)
from logger import getLogger
from result import Result

logger = getLogger(__name__)


@dataclass
class _Summary:
    count: int = 0
    total: float = 0.0
    max: float = 0.0
    last: float = 0.0

    def add(self, value: float) -> None:
        self.count += 1
        self.total += value
        self.max = max(self.max, value)
        self.last = value

    def response(self) -> SyncMetricSummary:
        return SyncMetricSummary(
            count=self.count,
            total=self.total,
            mean=self.total / self.count if self.count else 0.0,
            max=self.max,
            last=self.last,
        )


@dataclass
class _MutationCounters:
    latency_ms: _Summary = field(default_factory=_Summary)
    rejections: defaultdict[str, int] = field(default_factory=lambda: defaultdict[str, int](int))


class SyncMetrics:
    def __init__(self) -> None:
        self.reset()

    def reset(self) -> None:
        """Start counting again from zero."""
        self.since: datetime = datetime.now(UTC)
        self._bootstrap_seconds = _Summary()
        self._bootstrap_rows = _Summary()
        self._catch_up_ops = _Summary()
        self._mutations: defaultdict[str, _MutationCounters] = defaultdict(_MutationCounters)

    def record_bootstrap(self, user_id: int, seconds: float, rows: int) -> None:
        self._bootstrap_seconds.add(seconds)
        self._bootstrap_rows.add(rows)
        logger.info(f"Sync bootstrap for user {user_id}: {rows} rows in {seconds:.2f}s")

    def record_catch_up(self, user_id: int, ops: int) -> None:
        self._catch_up_ops.add(ops)
        logger.info(f"Sync catch-up for user {user_id}: {ops} ops")

    def record_mutation(self, name: str, milliseconds: float, error: str | None) -> None:
        counters = self._mutations[name]
        counters.latency_ms.add(milliseconds)
        if error is not None:
            counters.rejections[error] += 1

    async def snapshot_async(
        self, session: AsyncSession, open_connections: int
    ) -> Result[SyncMetricsResponse]:
        """Every counter, with the open connections and the change log's length."""
        length = await SyncAccess.log_length_async(session=session)
        if length.is_not_ok():
            logger.error(f"Could not count the sync log. {length.info()}")
            return Result[SyncMetricsResponse].from_result(length)
        return Result[SyncMetricsResponse].ok(
            SyncMetricsResponse(
                since=self.since,
                openConnections=open_connections,
                bootstrapSeconds=self._bootstrap_seconds.response(),
                bootstrapRows=self._bootstrap_rows.response(),
                catchUpOps=self._catch_up_ops.response(),
                mutations=[
                    SyncMutationMetrics(
                        name=name,
                        latencyMs=counters.latency_ms.response(),
                        rejections=dict(counters.rejections),
                    )
                    for name, counters in sorted(self._mutations.items())
                ],
                logLength=length.result(),
            )
        )


sync_metrics = SyncMetrics()
