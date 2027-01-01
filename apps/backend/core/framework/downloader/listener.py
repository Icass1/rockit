"""Whether the running download has somebody waiting to hear it."""

from contextvars import ContextVar

# Set by the worker for its own task and inherited by everything the download calls, so
# providers can skip politeness delays without passing a flag through every layer.
listener_waiting: ContextVar[bool] = ContextVar("listener_waiting", default=False)
