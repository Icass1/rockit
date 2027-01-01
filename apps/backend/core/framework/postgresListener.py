"""Receive PostgreSQL notifications for as long as the surrounding task runs."""

import asyncio
from collections.abc import Callable
from typing import Any

from core.access.db import db_context
from logger import getLogger

logger = getLogger(__name__)

HEALTH_SECONDS = 5.0
RETRY_SECONDS = 3.0


async def listen_async(
    channel: str,
    on_payload: Callable[[str], None],
    on_connected: Callable[[], None] | None = None,
) -> None:
    """Call on_payload for each notification, reconnecting after connection failures.

    Notifications sent while disconnected are lost; on_connected lets the caller catch up.
    """

    def receive(_connection: object, _pid: int, _channel: str, payload: str) -> None:
        on_payload(payload)

    while True:
        try:
            async with db_context.engine.connect() as conn:
                raw = await conn.get_raw_connection()
                driver: Any = raw.driver_connection
                await driver.add_listener(channel, receive)
                logger.info(f"Listening for '{channel}' notifications.")
                if on_connected is not None:
                    on_connected()
                while not driver.is_closed():
                    await asyncio.sleep(HEALTH_SECONDS)
                logger.warning(f"Listener connection for '{channel}' closed.")
        except asyncio.CancelledError:
            raise
        except Exception as e:
            logger.error(f"Listener for '{channel}' failed; reconnecting. ({e})")
        await asyncio.sleep(RETRY_SECONDS)
