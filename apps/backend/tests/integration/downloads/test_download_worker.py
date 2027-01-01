"""The downloader service's side of the queue, against a real database."""

import asyncio
import json
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from sqlalchemy import select, text, update

from core.access.db import db_context
from core.access.db.migrations import MIGRATIONS, is_current_async
from core.access.db.ormModels.download import DownloadRow
from core.access.db.ormModels.downloadGroup import DownloadGroupRow
from core.access.downloadQueueAccess import DownloadQueueAccess
from core.access.providerAccess import ProviderAccess
from core.access.userMessageAccess import USER_MESSAGE_CHANNEL
from core.enums.downloadStatusEnum import DownloadStatusEnum
from core.framework.downloader.baseDownload import BaseDownload
from core.framework.downloader.downloader import Downloader
from core.framework.downloader.downloadWorker import MAX_RETRIES, DownloadWorker
from core.framework.postgresListener import listen_async
from core.framework.websocket.userMessageRelay import UserMessageRelay
from core.framework.websocket.webSocketManager import ws_manager
from result import ResultCode
from tests.fake_object_store import FakeObjectStore
from tests.integration.downloads.fakeProvider import FakeProvider, create_song

pytestmark = pytest.mark.integration


async def enqueue(public_ids: list[str], play_requested: bool = False) -> None:
    async with db_context.session_scope_async() as session:
        started = await Downloader.download_multiple_medias_async(
            session=session,
            user_id=1,
            title="Group",
            public_ids=public_ids,
            play_requested=play_requested,
        )
        assert started.is_ok(), started.info()


async def rows() -> list[DownloadRow]:
    async with db_context.session_scope_async() as session:
        return list((await session.scalars(select(DownloadRow).order_by(DownloadRow.id))).all())


async def group() -> DownloadGroupRow:
    async with db_context.session_scope_async() as session:
        return (await session.scalars(select(DownloadGroupRow))).one()


async def change(**values: object) -> None:
    async with db_context.session_scope_async() as session:
        await session.execute(update(DownloadRow).values(**values))


async def eventually(check: Callable[[], Awaitable[bool]], seconds: float = 10.0) -> None:
    async with asyncio.timeout(seconds):
        while not await check():
            await asyncio.sleep(0.05)


async def drain(worker: DownloadWorker, count: int) -> None:
    for _ in range(count):
        await worker.run_once_async()
        await worker.wait_idle_async()
        await asyncio.sleep(0)


async def test_queued_downloads_run_oldest_first_and_finish_their_group(
    provider: FakeProvider, object_store: FakeObjectStore
) -> None:
    songs = [await create_song(number) for number in (1, 2, 3)]
    await enqueue(songs)
    assert provider.started == []
    await drain(DownloadWorker(max_downloads=4), count=3)
    assert provider.started == songs
    finished = await rows()
    assert [row.status_key for row in finished] == [DownloadStatusEnum.COMPLETED.value] * 3
    assert all(row.worker_id is None and row.date_ended is not None for row in finished)
    summary = await group()
    assert (summary.success, summary.status_key) == (3, DownloadStatusEnum.COMPLETED.value)
    assert sum(key.startswith("songs/") for key in object_store.objects) == 3


async def test_workers_never_share_a_download(provider: FakeProvider) -> None:
    provider.concurrency = 20
    songs = [await create_song(number) for number in range(12)]
    await enqueue(songs)
    workers = [DownloadWorker(max_downloads=4) for _ in range(3)]
    await asyncio.gather(*(worker.run_once_async() for worker in workers))
    await asyncio.gather(*(worker.wait_idle_async() for worker in workers))
    assert sorted(provider.started) == sorted(songs)


async def test_a_listener_passes_the_queue_and_the_provider_limit(provider: FakeProvider) -> None:
    provider.transfer = provider.block_async
    songs = [await create_song(number) for number in (1, 2, 3, 4)]
    await enqueue(songs[:2])
    worker = DownloadWorker(max_downloads=4)
    await worker.run_once_async()
    await asyncio.sleep(0.1)
    assert provider.started == songs[:1]
    await enqueue([songs[2]], play_requested=True)
    await enqueue([songs[3]], play_requested=True)
    await worker.run_once_async()
    await asyncio.sleep(0.1)
    # Whoever skipped ahead waits for the newest one; the provider's limit still holds the rest.
    assert provider.started[0] == songs[0]
    assert sorted(provider.started[1:]) == sorted(songs[2:])
    claims = [claim.media_public_id for claim, _ in worker._running.values()]  # pyright: ignore[reportPrivateUsage]
    assert claims == [songs[0], songs[3], songs[2]]
    await worker.stop_async()


@pytest.mark.parametrize(
    ("code", "seconds"), [(ResultCode.GENERAL_ERROR, 30), (ResultCode.RATE_LIMITED, 300)]
)
async def test_failures_wait_in_the_table_before_their_retry(
    provider: FakeProvider, code: int, seconds: int
) -> None:
    async def fail(download: BaseDownload) -> ResultCode:
        return ResultCode(code=code, message="No luck")

    provider.transfer = fail
    await enqueue([await create_song(1)])
    worker = DownloadWorker(max_downloads=1)
    await drain(worker, count=2)
    assert len(provider.started) == 1
    [row] = await rows()
    assert (row.status_key, row.retry_count) == (DownloadStatusEnum.RETRYING.value, 1)
    assert row.available_at is not None
    wait = (row.available_at - datetime.now(UTC)).total_seconds()
    assert seconds - 10 < wait <= seconds
    assert (await group()).date_ended is None

    for _ in range(MAX_RETRIES):
        await change(available_at=datetime.now(UTC))
        # Another process continues where the first one left off.
        await drain(DownloadWorker(max_downloads=1), count=1)
    [row] = await rows()
    assert (row.status_key, row.retry_count) == (DownloadStatusEnum.FAILED.value, MAX_RETRIES)
    assert len(provider.started) == 1 + MAX_RETRIES
    assert (await group()).status_key == DownloadStatusEnum.FAILED.value


async def test_cancelling_stops_the_running_download(provider: FakeProvider) -> None:
    provider.transfer = provider.block_async
    song = await create_song(1)
    await enqueue([song])
    task = asyncio.create_task(DownloadWorker(max_downloads=1).run_async())
    try:

        async def started() -> bool:
            return provider.started != []

        await eventually(started)
        [row] = await rows()
        async with db_context.session_scope_async() as session:
            cancelled = await Downloader.cancel_download_async(
                session=session, user_id=1, public_id=row.public_id
            )
            assert cancelled.is_ok(), cancelled.info()

        async def stopped() -> bool:
            return not [t for t in asyncio.all_tasks() if t.get_name() == f"Download {song}"]

        # Faster than the polling interval: the cancellation itself wakes the worker.
        await eventually(stopped, seconds=2.0)
        assert (await rows())[0].status_key == DownloadStatusEnum.CANCELLED.value
        assert (await group()).status_key == DownloadStatusEnum.CANCELLED.value
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


async def test_shutdown_returns_downloads_without_counting_a_retry(provider: FakeProvider) -> None:
    provider.transfer = provider.block_async
    await enqueue([await create_song(1)])
    first = DownloadWorker(max_downloads=1)
    await first.run_once_async()
    await first.stop_async()
    [row] = await rows()
    assert (row.status_key, row.retry_count) == (DownloadStatusEnum.PENDING.value, 0)
    provider.transfer = provider.succeed_async
    await drain(DownloadWorker(max_downloads=1), count=1)
    assert (await rows())[0].status_key == DownloadStatusEnum.COMPLETED.value


async def test_a_crashed_workers_download_is_taken_over(provider: FakeProvider) -> None:
    release = asyncio.Event()

    async def slow(download: BaseDownload) -> bytes:
        await release.wait()
        return b"late audio"

    provider.transfer = slow
    await enqueue([await create_song(1)])
    lost = DownloadWorker(max_downloads=1)
    await lost.run_once_async()

    async def started() -> bool:
        return provider.started != []

    await eventually(started)
    successor = DownloadWorker(max_downloads=1)
    provider.transfer = provider.succeed_async
    await drain(successor, count=1)
    assert len(provider.started) == 1
    await change(lease_expires_at=datetime.now(UTC) - timedelta(seconds=1))
    await drain(successor, count=1)
    [row] = await rows()
    assert (row.status_key, row.retry_count) == (DownloadStatusEnum.COMPLETED.value, 1)
    # The first worker was only slow. It must not overwrite the outcome.
    await change(status_key=DownloadStatusEnum.FAILED.value)
    release.set()
    await lost.wait_idle_async()
    assert (await rows())[0].status_key == DownloadStatusEnum.FAILED.value


async def test_a_download_that_always_crashes_the_worker_ends(provider: FakeProvider) -> None:
    await enqueue([await create_song(1)])
    await change(
        status_key=DownloadStatusEnum.IN_PROGRESS.value,
        retry_count=MAX_RETRIES,
        worker_id="crashed",
        lease_expires_at=datetime.now(UTC) - timedelta(seconds=1),
    )
    await drain(DownloadWorker(max_downloads=1), count=1)
    assert provider.started == []
    assert (await rows())[0].status_key == DownloadStatusEnum.FAILED.value


async def test_progress_reaches_users_connected_to_the_backend(
    provider: FakeProvider, monkeypatch: pytest.MonkeyPatch
) -> None:
    messages: list[dict[str, Any]] = []
    connected = asyncio.Event()

    def receive(payload: str) -> None:
        data = json.loads(payload)
        assert data["userId"] == 1
        messages.append(json.loads(data["message"]))

    listener = asyncio.create_task(
        listen_async(channel=USER_MESSAGE_CHANNEL, on_payload=receive, on_connected=connected.set)
    )
    try:
        async with asyncio.timeout(5):
            await connected.wait()
        monkeypatch.setattr(ws_manager, "relay", UserMessageRelay.publish_async)
        song = await create_song(1)
        await enqueue([song])
        await drain(DownloadWorker(max_downloads=1), count=1)

        async def arrived() -> bool:
            return any(
                message.get("mediaPublicId") == song and message.get("status") == "COMPLETED"
                for message in messages
            )

        await eventually(arrived, seconds=3.0)
    finally:
        listener.cancel()
        await asyncio.gather(listener, return_exceptions=True)


async def test_an_existing_download_table_becomes_the_queue(provider: FakeProvider) -> None:
    song = await create_song(1)
    await enqueue([song])
    migration = next(item for item in MIGRATIONS if item.name == "download_work_queue")
    async with db_context.engine.begin() as conn:
        await conn.execute(text("DROP INDEX core.ix_download_queue"))
        for column in (
            "replace_existing",
            "play_requested",
            "available_at",
            "worker_id",
            "lease_expires_at",
        ):
            await conn.execute(text(f"ALTER TABLE core.download DROP COLUMN {column}"))
        await conn.execute(
            text("DELETE FROM core.database_migrations WHERE version = :version"),
            {"version": migration.version},
        )
    assert not await is_current_async(db_context.engine)
    from core.access.db.migrations import apply_migrations_async

    await apply_migrations_async(db_context.engine)
    assert await is_current_async(db_context.engine)
    async with db_context.session_scope_async() as session:
        claimed = await DownloadQueueAccess.claim_next_async(
            session=session, worker_id="worker", lease_seconds=60, busy_provider_ids=[]
        )
    assert [claim.media_public_id for claim in claimed.result()] == [song]


async def test_two_processes_can_register_the_same_provider(provider: FakeProvider) -> None:
    async def register() -> int:
        async with db_context.session_scope_async() as session:
            added = await ProviderAccess.add_provider(session, name="New", module="new.provider")
            assert added.is_ok(), added.info()
            return added.result().id

    ids = await asyncio.gather(*(register() for _ in range(5)))
    assert len(set(ids)) == 1
