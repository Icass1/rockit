"""The sync sources and mutations clients can use, registered by the features that own them.

Every module under ``core.framework.sync.features`` is imported the first time the
registry is read, so a core feature only has to exist to be registered. Provider
packages register theirs when the provider is imported.
"""

import pkgutil
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from importlib import import_module
from typing import Any

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from core.framework.sync import features
from core.framework.sync.syncSource import SyncSource
from logger import getLogger
from result import Result

logger = getLogger(__name__)

# Bump when a row shape changes, together with ``ROCKIT_SYNC_SCHEMA_VERSION`` in the
# shared client: clients on another version re-bootstrap.
SCHEMA_VERSION = 1

MutationHandler = Callable[[AsyncSession, int, Any], Awaitable[Result[bool]]]


@dataclass(frozen=True)
class SyncMutationEntry:
    args_model: type[BaseModel]
    handler: MutationHandler


_sources: list[SyncSource] = []
_mutations: dict[str, SyncMutationEntry] = {}
_loaded: bool = False
_installed: bool = False


def register_sync_source(source: SyncSource) -> SyncSource:
    """Add a source; its tables must not belong to another source."""
    if _installed:
        logger.error(
            f"Sync source {source.name} registered after the change log was installed; "
            "its watched tables have no triggers until the next start"
        )
    taken = {table for other in _sources for table in other.tables}
    clash = taken.intersection(source.tables)
    if clash:
        raise ValueError(f"Sync tables {sorted(clash)} already belong to another source")
    _sources.append(source)
    return source


def sync_mutation[A: BaseModel](
    name: str, args_model: type[A]
) -> Callable[
    [Callable[[AsyncSession, int, A], Awaitable[Result[bool]]]],
    Callable[[AsyncSession, int, A], Awaitable[Result[bool]]],
]:
    """Register a mutation handler under the name clients send.

    A handler only writes core tables and returns OK, or a non-OK result to reject
    the mutation. It never builds rows: the change log delivers what it wrote.
    """

    def decorator(
        handler: Callable[[AsyncSession, int, A], Awaitable[Result[bool]]],
    ) -> Callable[[AsyncSession, int, A], Awaitable[Result[bool]]]:
        if name in _mutations:
            raise ValueError(f"Sync mutation {name} is already registered")
        _mutations[name] = SyncMutationEntry(args_model=args_model, handler=handler)
        return handler

    return decorator


def _ensure_loaded() -> None:
    global _loaded
    if _loaded:
        return
    _loaded = True
    for module in pkgutil.walk_packages(features.__path__, prefix=f"{features.__name__}."):
        import_module(module.name)


class SyncRegistry:
    @staticmethod
    def sources() -> list[SyncSource]:
        """Every registered source, in registration order."""
        _ensure_loaded()
        return list(_sources)

    @staticmethod
    def mutation(name: str) -> SyncMutationEntry | None:
        """The mutation registered under ``name``, if any."""
        _ensure_loaded()
        return _mutations.get(name)

    @staticmethod
    def watched_tables() -> tuple[str, ...]:
        """Core tables any source watches, each once."""
        _ensure_loaded()
        return tuple(dict.fromkeys(t for source in _sources for t in source.watched_tables))

    @staticmethod
    def mark_installed() -> None:
        """Note that triggers exist for the current sources; later ones are reported."""
        global _installed
        _installed = True
