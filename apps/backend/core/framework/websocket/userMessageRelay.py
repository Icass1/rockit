"""Carry WebSocket messages from the downloader process to the backend's connections."""

import asyncio
import json

from core.access.db import db_context
from core.access.userMessageAccess import USER_MESSAGE_CHANNEL, UserMessageAccess
from core.framework.postgresListener import listen_async
from core.framework.websocket.webSocketManager import ws_manager
from logger import getLogger

logger = getLogger(__name__)


class UserMessageRelay:
    @staticmethod
    async def publish_async(user_id: int, message: str) -> None:
        """Hand a serialized message to the backend. Losing one never fails the caller."""
        try:
            async with db_context.session_scope_async() as session:
                published = await UserMessageAccess.publish_async(
                    session=session, user_id=user_id, message=message
                )
            if published.is_not_ok():
                logger.error(f"Could not relay a message to the backend. {published.info()}")
        except Exception:
            logger.exception("Could not relay a message to the backend")

    @staticmethod
    async def run_async() -> None:
        """Deliver relayed messages in the order they were committed."""
        pending: asyncio.Queue[str] = asyncio.Queue()
        listener = asyncio.create_task(
            listen_async(channel=USER_MESSAGE_CHANNEL, on_payload=pending.put_nowait),
            name="User message listener",
        )
        try:
            while True:
                await UserMessageRelay._deliver_async(payload=await pending.get())
        finally:
            listener.cancel()
            await asyncio.gather(listener, return_exceptions=True)

    @staticmethod
    async def _deliver_async(payload: str) -> None:
        try:
            data = json.loads(payload)
            await ws_manager.send_text_to_user_async(
                user_id=int(data["userId"]), text=str(data["message"])
            )
        except Exception:
            logger.exception("Could not deliver a relayed message")
