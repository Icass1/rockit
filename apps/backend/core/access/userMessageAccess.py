"""WebSocket messages handed from the downloader to the backend that owns the sockets."""

import json

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.utils.safeAsyncCall import safe_async
from result import ResultCode

USER_MESSAGE_CHANNEL = "rockit_user_message"
# PostgreSQL rejects NOTIFY payloads of 8000 bytes or more.
MAX_PAYLOAD_BYTES = 7999


class UserMessageAccess:
    @staticmethod
    @safe_async
    async def publish_async(session: AsyncSession, user_id: int, message: str) -> ResultCode:
        """Send one serialized message to every backend once this transaction commits."""
        payload = json.dumps({"userId": user_id, "message": message}, ensure_ascii=False)
        if len(payload.encode()) > MAX_PAYLOAD_BYTES:
            return ResultCode(code=ResultCode.BAD_REQUEST, message="Message too large to relay")
        await session.execute(
            text("SELECT pg_notify(:channel, :payload)"),
            {"channel": USER_MESSAGE_CHANNEL, "payload": payload},
        )
        return ResultCode(code=ResultCode.OK, message="OK")
