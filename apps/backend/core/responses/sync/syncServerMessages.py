"""Messages the server sends on the sync WebSocket (``/sync/v1``)."""

from typing import Any, Literal

from pydantic import BaseModel


class SyncRowOp(BaseModel):
    """Put a row in a table, or delete it when ``value`` is null."""

    table: str
    key: str
    value: dict[str, Any] | None


class SyncWelcomeMessage(BaseModel):
    """Reply to hello: whether a full bootstrap or a catch-up follows."""

    type: Literal["welcome"] = "welcome"
    protocol: int
    schemaVersion: int
    mode: Literal["bootstrap", "catchup"]


class SyncBootstrapBeginMessage(BaseModel):
    """Start of a bootstrap, with the number of rows each table will receive."""

    type: Literal["bootstrap_begin"] = "bootstrap_begin"
    totals: dict[str, int]


class SyncBootstrapRowsMessage(BaseModel):
    """A chunk of bootstrap rows; ``sent`` counts every row sent so far."""

    type: Literal["bootstrap_rows"] = "bootstrap_rows"
    ops: list[SyncRowOp]
    sent: int


class SyncBootstrapEndMessage(BaseModel):
    """End of a bootstrap. Tables the client holds are replaced by what was sent."""

    type: Literal["bootstrap_end"] = "bootstrap_end"
    cursor: int


class SyncChangesMessage(BaseModel):
    """Changes up to ``cursor``. Rows outside the log (fetches) carry the same shape."""

    type: Literal["changes"] = "changes"
    cursor: int
    ops: list[SyncRowOp]


class SyncMutationResultMessage(BaseModel):
    """Outcome of a mutation.

    When accepted, its effect is in the log at or before ``cursor``: the client
    drops the optimistic copy once its own cursor reaches it. When rejected, the
    client drops it at once, which undoes it.
    """

    type: Literal["mutation_result"] = "mutation_result"
    mutationId: str
    ok: bool
    cursor: int | None = None
    error: str | None = None


class SyncErrorMessage(BaseModel):
    """A protocol error; the server closes the connection after sending it."""

    type: Literal["error"] = "error"
    code: str
    message: str
