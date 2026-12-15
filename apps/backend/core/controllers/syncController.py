"""Sync engine WebSocket (``/sync/v1``).

The client sends ``hello`` first; the server replies with a bootstrap or a catch-up
and then pushes every change to the client's data as it is committed. Mutations
are sent as named commands and answered with ``mutation_result``.
"""

import asyncio
import json
from collections.abc import Awaitable
from typing import Annotated

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field, TypeAdapter, ValidationError

from core.controllers.wsController import get_user_id_from_websocket
from core.framework.sync.syncConnection import PROTOCOL_UNSUPPORTED, SyncConnection
from core.framework.sync.syncHub import sync_hub
from core.requests.sync.syncClientMessages import (
    SyncFetchRequest,
    SyncHelloRequest,
    SyncMutateRequest,
    SyncSubscribeRequest,
    SyncUnsubscribeRequest,
)
from core.responses.sync.syncServerMessages import SyncErrorMessage
from logger import getLogger
from result import ResultCode

logger = getLogger(__name__)
router = APIRouter(prefix="/sync", tags=["Core", "Sync"])

HELLO_TIMEOUT_SECONDS = 10.0

_client_message: TypeAdapter[
    SyncMutateRequest | SyncSubscribeRequest | SyncUnsubscribeRequest | SyncFetchRequest
] = TypeAdapter(
    Annotated[
        SyncMutateRequest | SyncSubscribeRequest | SyncUnsubscribeRequest | SyncFetchRequest,
        Field(discriminator="type"),
    ]
)


async def _reject(websocket: WebSocket, code: str, message: str) -> None:
    await websocket.send_text(SyncErrorMessage(code=code, message=message).model_dump_json())
    await websocket.close(code=4400, reason=code)


@router.websocket("/v1")
async def sync_endpoint(websocket: WebSocket) -> None:
    """Serve one sync client."""
    try:
        user_id = await get_user_id_from_websocket(websocket)
    except WebSocketDisconnect as e:
        # Accept before closing: a refused handshake reaches browsers as code 1006,
        # which clients cannot tell apart from a network failure.
        logger.warning(f"Sync client rejected: {e.reason}")
        await websocket.accept()
        await websocket.close(code=e.code, reason=e.reason or "")
        return
    await websocket.accept()
    if not sync_hub.ready:
        logger.error("Sync client connected while the sync engine is unavailable")
        await _reject(websocket, "SYNC_UNAVAILABLE", "Sync engine unavailable")
        return

    try:
        raw_hello = await asyncio.wait_for(websocket.receive_text(), timeout=HELLO_TIMEOUT_SECONDS)
        hello = SyncHelloRequest.model_validate_json(raw_hello)
    except (TimeoutError, ValidationError) as e:
        logger.warning(f"Sync client sent no valid hello. ({e})")
        await _reject(websocket, "SYNC_HELLO_REQUIRED", "Send hello first")
        return
    except WebSocketDisconnect:
        return

    async def send(message: BaseModel) -> None:
        await websocket.send_text(message.model_dump_json())

    connection = SyncConnection(user_id=user_id, send=send)
    sync_hub.register(connection)
    tasks: set[asyncio.Task[None]] = set()
    try:
        started = await connection.start_async(hello=hello)
        if started.is_not_ok():
            if started.message() == PROTOCOL_UNSUPPORTED:
                # 4400 tells the client not to retry until it is updated.
                await websocket.close(code=4400, reason=PROTOCOL_UNSUPPORTED)
                return
            logger.error(f"Sync session could not start. {started.message()}")
            await websocket.close(code=1011, reason="SYNC_START_FAILED")
            return
        while True:
            text = await websocket.receive_text()
            try:
                message = _client_message.validate_python(json.loads(text))
            except (ValidationError, json.JSONDecodeError) as e:
                logger.warning(f"Invalid sync message from user {user_id}. ({e})")
                continue
            # Mutations run concurrently; reads of the log stay ordered per connection.
            if isinstance(message, SyncMutateRequest):
                task = asyncio.create_task(connection.mutate_async(request=message))
            elif isinstance(message, SyncSubscribeRequest):
                task = asyncio.create_task(_log_result(connection.subscribe_async(request=message)))
            elif isinstance(message, SyncFetchRequest):
                task = asyncio.create_task(_log_result(connection.fetch_async(request=message)))
            else:
                connection.unsubscribe(request=message)
                continue
            tasks.add(task)
            task.add_done_callback(tasks.discard)
    except WebSocketDisconnect:
        pass
    finally:
        sync_hub.unregister(connection)
        for task in list(tasks):
            task.cancel()
        await connection.close_async()


async def _log_result(operation: Awaitable[ResultCode]) -> None:
    result = await operation
    if result.is_not_ok():
        logger.error(f"Sync request failed. {result.message()}")
