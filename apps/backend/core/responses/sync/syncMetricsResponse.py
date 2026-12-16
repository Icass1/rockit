from datetime import datetime

from pydantic import BaseModel


class SyncMetricSummary(BaseModel):
    """Observations of one quantity since the server started."""

    count: int
    total: float
    mean: float
    max: float
    last: float


class SyncMutationMetrics(BaseModel):
    name: str
    # From receiving the mutation to answering it.
    latencyMs: SyncMetricSummary
    # Error code to how often it rejected this mutation.
    rejections: dict[str, int]


class SyncMetricsResponse(BaseModel):
    """The sync engine's counters on this server process."""

    since: datetime
    openConnections: int
    bootstrapSeconds: SyncMetricSummary
    bootstrapRows: SyncMetricSummary
    # Ops sent to a reconnecting client before it was current.
    catchUpOps: SyncMetricSummary
    mutations: list[SyncMutationMetrics]
    # Rows in the change log now.
    logLength: int
