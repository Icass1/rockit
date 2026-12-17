"""Process-wide sync service: installs the change log and wakes connections on commits."""

import asyncio
from typing import Any

from core.access.db import db_context
from core.access.syncSchemaAccess import SYNC_NOTIFY_CHANNEL, SyncSchemaAccess
from core.framework.sync.legacyMessages import legacy_message_relay
from core.framework.sync.syncConnection import SyncConnection
from core.framework.sync.syncRegistry import SyncRegistry
from logger import getLogger

logger = getLogger(__name__)

LISTENER_HEALTH_SECONDS = 5.0
LISTENER_RETRY_SECONDS = 3.0
PRUNE_INTERVAL_SECONDS = 6 * 60 * 60
# Clients that were away longer re-bootstrap instead of catching up.
CHANGE_LOG_RETENTION_DAYS = 30


class SyncHub:
    def __init__(self) -> None:
        self._connections: set[SyncConnection] = set()
        self._tasks: list[asyncio.Task[None]] = []
        self.ready: bool = False

    async def start_async(self) -> None:
        """Install the change log and start listening for commits."""
        installed = await SyncSchemaAccess.install_async(
            engine=db_context.engine, watched_tables=SyncRegistry.watched_tables()
        )
        if installed.is_not_ok():
            logger.error(f"Sync engine disabled: change log unavailable. {installed.message()}")
            return
        SyncRegistry.mark_installed()
        self.ready = True
        # Clients from before the sync engine still learn of library and playlist
        # changes over /ws; the relay makes those messages from the change log.
        relay_started = await legacy_message_relay.start_async()
        if relay_started.is_not_ok():
            logger.error(f"Legacy /ws messages start late. {relay_started.message()}")
        self._tasks = [
            asyncio.create_task(self._listen_async(), name="Sync listener"),
            asyncio.create_task(self._prune_async(), name="Sync log pruning"),
            asyncio.create_task(legacy_message_relay.run_async(), name="Legacy /ws messages"),
        ]

    async def stop_async(self) -> None:
        """Stop background tasks and every connection."""
        for task in self._tasks:
            task.cancel()
        for task in self._tasks:
            try:
                await task
            except asyncio.CancelledError:
                pass
        for connection in list(self._connections):
            await connection.close_async()
        self._connections.clear()

    @property
    def connection_count(self) -> int:
        """How many clients are connected to this process."""
        return len(self._connections)

    def register(self, connection: SyncConnection) -> None:
        self._connections.add(connection)

    def unregister(self, connection: SyncConnection) -> None:
        self._connections.discard(connection)

    def _wake_all(self) -> None:
        for connection in self._connections:
            connection.wake()
        legacy_message_relay.wake()

    def _on_notify(self, *_args: object) -> None:
        self._wake_all()

    async def _listen_async(self) -> None:
        while True:
            try:
                async with db_context.engine.connect() as conn:
                    raw = await conn.get_raw_connection()
                    driver: Any = raw.driver_connection
                    await driver.add_listener(SYNC_NOTIFY_CHANNEL, self._on_notify)
                    logger.info("Sync listener connected.")
                    # Commits may have happened while the listener was down.
                    self._wake_all()
                    while not driver.is_closed():
                        await asyncio.sleep(LISTENER_HEALTH_SECONDS)
                    logger.warning("Sync listener connection closed.")
            except asyncio.CancelledError:
                raise
            except Exception as e:
                logger.error(f"Sync listener failed; reconnecting. ({e})")
            await asyncio.sleep(LISTENER_RETRY_SECONDS)

    async def _prune_async(self) -> None:
        while True:
            pruned = await SyncSchemaAccess.prune_async(
                engine=db_context.engine, keep_days=CHANGE_LOG_RETENTION_DAYS
            )
            if pruned.is_not_ok():
                logger.error(f"Could not prune the sync log. {pruned.info()}")
            elif pruned.result():
                logger.info(f"Pruned {pruned.result()} sync change(s).")
            await asyncio.sleep(PRUNE_INTERVAL_SECONDS)


sync_hub = SyncHub()
