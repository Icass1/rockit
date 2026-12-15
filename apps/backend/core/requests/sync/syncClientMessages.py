"""Messages a client sends on the sync WebSocket (``/sync/v1``)."""

from typing import Any, Literal

from pydantic import BaseModel, Field


class SyncHelloRequest(BaseModel):
    """First message of a connection: the client's protocol, data version and cursor.

    ``schemaVersion`` is the server schema the client's stored rows arrived in
    (taken from the ``welcome`` of their bootstrap), so a client built for an
    older schema bootstraps once and then catches up. A missing cursor, another
    schema version or a cursor the log no longer covers makes the server send a
    full bootstrap; otherwise it sends what was missed.
    """

    type: Literal["hello"] = "hello"
    protocol: int
    schemaVersion: int
    cursor: int | None = None
    subscriptions: list[str] = Field(default_factory=list)


class SyncMutateRequest(BaseModel):
    """Run a named mutation. The client has already applied it optimistically."""

    type: Literal["mutate"] = "mutate"
    mutationId: str = Field(min_length=1, max_length=64)
    name: str
    args: dict[str, Any]


class SyncSubscribeRequest(BaseModel):
    """Keep media outside the library (and everything inside them) in sync."""

    type: Literal["subscribe"] = "subscribe"
    publicIds: list[str]


class SyncUnsubscribeRequest(BaseModel):
    """Stop keeping previously subscribed media in sync."""

    type: Literal["unsubscribe"] = "unsubscribe"
    publicIds: list[str]


class SyncFetchRequest(BaseModel):
    """Send these rows once, for references the client is missing."""

    type: Literal["fetch"] = "fetch"
    publicIds: list[str]
