"""The downloader service: `python -m app.downloader`.

It shares the backend's code, database and object storage but serves no HTTP. The backend
queues downloads in core.download; this process runs them and reports back through the
database, so either one can restart without the other.
"""

import asyncio
import signal

from core.access.db import db_context
from core.framework import providers
from core.framework.downloader.downloadWorker import DownloadWorker
from core.framework.storage import Storage
from core.framework.websocket.userMessageRelay import UserMessageRelay
from core.framework.websocket.webSocketManager import ws_manager
from logger import getLogger

logger = getLogger(__name__)


async def run_async() -> None:
    """Run downloads until the process is asked to stop."""
    worker = asyncio.create_task(_work_async(), name="Download worker")
    loop = asyncio.get_running_loop()
    for stop_signal in (signal.SIGINT, signal.SIGTERM):
        loop.add_signal_handler(stop_signal, worker.cancel)
    try:
        await worker
    except asyncio.CancelledError:
        logger.info("Downloader stopped.")
    finally:
        await db_context.close()


async def _work_async() -> None:
    await db_context.attach_async()
    await Storage.ensure_bucket_async()
    async with db_context.session_scope_async() as session:
        await providers.async_init(session=session)
    for provider in providers.get_providers():
        health = await provider.check_health_async()
        if health.is_not_ok():
            logger.error(f"Provider {provider.get_name()} is not ready: {health.message()}")
    # Users are connected to the backend, not to this process.
    ws_manager.relay = UserMessageRelay.publish_async
    await DownloadWorker().run_async()


if __name__ == "__main__":
    asyncio.run(run_async())
