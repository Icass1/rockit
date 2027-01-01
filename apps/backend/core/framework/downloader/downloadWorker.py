"""Runs queued downloads. Lives in the downloader service, never in the API process.

core.download is the queue: the backend inserts rows, this worker claims them, renews a
lease while it works and writes the outcome back. Several workers can share the queue.
"""

import asyncio
from datetime import UTC, datetime, timedelta
from logging import Logger

from sqlalchemy.ext.asyncio import AsyncSession

from constants import DOWNLOAD_THREADS
from core.access.db import db_context
from core.access.downloadAccess import DownloadAccess
from core.access.downloadQueueAccess import DOWNLOAD_QUEUE_CHANNEL, DownloadQueueAccess
from core.access.downloadStreamAccess import DownloadStreamAccess
from core.enums.downloadStatusEnum import DownloadStatusEnum
from core.framework import providers
from core.framework.contentRating import ContentRatings
from core.framework.downloader.deferredDownload import DeferredDownload
from core.framework.downloader.listener import listener_waiting
from core.framework.downloader.liveAudio import part_key
from core.framework.models.claimedDownload import ClaimedDownload
from core.framework.notification import Notification
from core.framework.objectFiles import ObjectFiles
from core.framework.postgresListener import listen_async
from core.framework.websocket.webSocketManager import ws_manager
from core.utils.createId import create_id
from logger import getLogger
from result import ResultCode

logger: Logger = getLogger(__name__)

MAX_RETRIES: int = 4

# Ordinary failures: something broke, try again shortly.
RETRY_DELAYS_SECONDS: list[float] = [30.0, 120.0, 600.0, 1800.0]

# Throttling: the provider told us to slow down, so retrying in 30 seconds only
# deepens the block. Use a longer backoff for quota and throttling failures.
RATE_LIMIT_RETRY_DELAYS_SECONDS: list[float] = [300.0, 1800.0, 3600.0, 7200.0]

# One song playing, the next one being prepared, and room for skipping ahead.
MAX_LISTENER_DOWNLOADS: int = 4

# A crashed worker's downloads become claimable once its lease runs out.
LEASE_SECONDS: float = 60.0
# Notifications wake the worker at once; polling finds due retries and expired leases.
POLL_SECONDS: float = 5.0

STREAM_RETENTION = timedelta(hours=12)
STREAM_CLEANUP_SECONDS: float = 600.0
STREAM_CLEANUP_BATCH: int = 50


class DownloadWorker:
    def __init__(self, max_downloads: int = DOWNLOAD_THREADS) -> None:
        self.worker_id: str = create_id(32)
        self._max_downloads: int = max_downloads
        self._running: dict[int, tuple[ClaimedDownload, asyncio.Task[None]]] = {}
        # Downloads already writing their outcome; they no longer need or show a lease.
        self._finishing: set[int] = set()
        # Downloads allowed beyond the limits because somebody is waiting to hear them.
        self._extra_ids: set[int] = set()
        self._wake: asyncio.Event = asyncio.Event()

    async def run_async(self) -> None:
        """Claim and run downloads until cancelled, then return them to the queue."""
        background = [
            asyncio.create_task(
                listen_async(
                    channel=DOWNLOAD_QUEUE_CHANNEL,
                    on_payload=lambda _payload: self._wake.set(),
                    on_connected=self._wake.set,
                ),
                name="Download queue listener",
            ),
            asyncio.create_task(self._clean_streams_forever_async(), name="Live audio cleanup"),
        ]
        logger.info(f"Download worker {self.worker_id} started.")
        try:
            while True:
                # Cleared first, so a wake during the pass is not lost.
                self._wake.clear()
                try:
                    await self.run_once_async()
                except Exception:
                    logger.exception("Download queue pass failed; trying again")
                try:
                    await asyncio.wait_for(self._wake.wait(), timeout=POLL_SECONDS)
                except TimeoutError:
                    pass
        finally:
            for task in background:
                task.cancel()
            await asyncio.gather(*background, return_exceptions=True)
            await self.stop_async()

    async def run_once_async(self) -> None:
        """Renew leases, stop downloads that were cancelled, and fill the free slots."""
        if not await self._renew_async():
            return
        while len(self._running) < self._max_downloads:
            if not await self._claim_async(play_only=False):
                break
        while len(self._extra_ids) < MAX_LISTENER_DOWNLOADS:
            # Whoever pressed play must not wait behind a long playlist.
            if not await self._claim_async(play_only=True):
                break

    async def wait_idle_async(self) -> None:
        """Wait for the downloads running now."""
        await asyncio.gather(*(task for _, task in self._running.values()), return_exceptions=True)

    async def stop_async(self) -> None:
        """Stop working and let another worker take over right away."""
        await self._cancel_async(download_ids=set(self._running))
        async with db_context.session_scope_async() as session:
            released = await DownloadQueueAccess.release_async(
                session=session, worker_id=self.worker_id
            )
        if released.is_not_ok():
            logger.error(f"Could not return downloads to the queue. {released.info()}")

    def _busy_provider_ids(self) -> list[int]:
        """Providers already running as many downloads as they allow."""
        counts: dict[int, int] = {}
        for claim, _ in self._running.values():
            counts[claim.provider_id] = counts.get(claim.provider_id, 0) + 1
        busy: list[int] = []
        for provider_id, count in counts.items():
            provider = providers.find_provider(provider_id)
            if count >= (provider.download_concurrency_limit() if provider else 2):
                busy.append(provider_id)
        return busy

    async def _claim_async(self, play_only: bool) -> bool:
        async with db_context.session_scope_async() as session:
            claimed = await DownloadQueueAccess.claim_next_async(
                session=session,
                worker_id=self.worker_id,
                lease_seconds=LEASE_SECONDS,
                busy_provider_ids=[] if play_only else self._busy_provider_ids(),
                play_only=play_only,
            )
        if claimed.is_not_ok():
            logger.error(f"Could not claim a download. {claimed.info()}")
            return False
        for claim in claimed.result():
            # Cancelled and retried faster than this worker noticed the cancellation.
            await self._cancel_async(download_ids={claim.download_id})
            if play_only:
                self._extra_ids.add(claim.download_id)
            logger.info(f"Starting download: {claim.media_public_id}")
            task = asyncio.create_task(
                self._run_async(claim=claim), name=f"Download {claim.media_public_id}"
            )
            self._running[claim.download_id] = (claim, task)
            task.add_done_callback(lambda done, claim=claim: self._on_done(claim, done))
        return bool(claimed.result())

    def _on_done(self, claim: ClaimedDownload, task: asyncio.Task[None]) -> None:
        running = self._running.get(claim.download_id)
        if running is not None and running[1] is task:
            del self._running[claim.download_id]
            self._finishing.discard(claim.download_id)
            self._extra_ids.discard(claim.download_id)
        self._wake.set()

    async def _renew_async(self) -> bool:
        """Keep this worker's downloads and drop the ones it no longer owns."""
        download_ids = set(self._running) - self._finishing
        if not download_ids:
            return True
        async with db_context.session_scope_async() as session:
            owned = await DownloadQueueAccess.renew_async(
                session=session,
                worker_id=self.worker_id,
                download_ids=list(download_ids),
                lease_seconds=LEASE_SECONDS,
            )
        if owned.is_not_ok():
            logger.error(f"Could not renew download leases. {owned.info()}")
            return False
        await self._cancel_async(download_ids=download_ids - owned.result() - self._finishing)
        return True

    async def _cancel_async(self, download_ids: set[int]) -> None:
        tasks = [
            task for download_id, (_, task) in self._running.items() if download_id in download_ids
        ]
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
            # Let the done callbacks forget them before anything else is claimed.
            await asyncio.sleep(0)

    async def _run_async(self, claim: ClaimedDownload) -> None:
        # A retry takes its time: the quick way has just failed, and nobody waits that long.
        listener_waiting.set(claim.play_requested and claim.retry_count == 0)
        try:
            async with db_context.session_scope_async() as session:
                await self._download_async(session=session, claim=claim)
        except Exception:
            # The lease runs out and the download is attempted again, counted as a retry.
            logger.exception(f"Download {claim.media_public_id} stopped unexpectedly")
            return
        await self._complete_group_async(group_id=claim.download_group_id)

    async def _download_async(self, session: AsyncSession, claim: ClaimedDownload) -> None:
        download = DeferredDownload(
            public_id=claim.media_public_id,
            download_id=claim.download_id,
            download_group_id=claim.download_group_id,
            user_id=claim.user_id,
        )
        download.provider_id = claim.provider_id
        download.retry_count = claim.retry_count
        download.replace_existing = claim.replace_existing
        download.title = claim.media_public_id
        if claim.retry_count > MAX_RETRIES:
            # It took its worker down every time; do not let it do so forever.
            result = ResultCode(code=ResultCode.GENERAL_ERROR, message="Download kept crashing")
        else:
            result = await download.download_method_async(session)
        if result.is_ok():
            rating = await ContentRatings.ingest_download_async(
                session=session, public_id=claim.media_public_id
            )
            if rating.is_not_ok():
                logger.error("Content rating persistence failed: %s", rating.info())
                result = rating

        owned = await DownloadQueueAccess.lock_owned_async(
            session=session, worker_id=self.worker_id, download_id=claim.download_id
        )
        if owned.is_not_ok() or not owned.result():
            logger.info(f"Download {claim.media_public_id} was cancelled or taken over")
            await session.rollback()
            return
        self._finishing.add(claim.download_id)
        if result.is_not_ok():
            logger.error(f"Download {claim.media_public_id} failed: {result.message()}")
        if result.is_not_ok() and result.is_retryable() and claim.retry_count < MAX_RETRIES:
            await self._retry_later_async(
                session=session,
                claim=claim,
                download=download,
                rate_limited=result.is_rate_limited(),
            )
        else:
            await self._finalize_async(
                session=session, claim=claim, download=download, success=result.is_ok()
            )

    @staticmethod
    async def _retry_later_async(
        session: AsyncSession,
        claim: ClaimedDownload,
        download: DeferredDownload,
        rate_limited: bool,
    ) -> None:
        retry_count = claim.retry_count + 1
        delays = RATE_LIMIT_RETRY_DELAYS_SECONDS if rate_limited else RETRY_DELAYS_SECONDS
        delay = delays[min(retry_count, len(delays)) - 1]
        provider = providers.find_provider(claim.provider_id)
        if provider is not None:
            delay = max(delay, provider.download_cooldown_remaining())
        scheduled = await DownloadQueueAccess.schedule_retry_async(
            session=session,
            download_id=claim.download_id,
            retry_count=retry_count,
            delay_seconds=delay,
        )
        if scheduled.is_not_ok():
            raise RuntimeError(f"Could not schedule a retry. {scheduled.info()}")
        await session.commit()
        logger.info(f"Retry #{retry_count} of {claim.media_public_id} in {delay:.0f}s")
        await ws_manager.broadcast_progress_async(
            user_id=claim.user_id,
            download_public_id=claim.download_public_id,
            media_public_id=claim.media_public_id,
            title=download.title,
            subTitle=download.artist,
            status=DownloadStatusEnum.RETRYING,
            progress=0.0,
            date_started=datetime.now(UTC),
            date_ended=None,
            retry_count=retry_count,
        )

    @staticmethod
    async def _finalize_async(
        session: AsyncSession, claim: ClaimedDownload, download: DeferredDownload, success: bool
    ) -> None:
        finalized = await DownloadAccess.finalize_download_async(
            session=session,
            download_id=claim.download_id,
            status_key=(
                DownloadStatusEnum.COMPLETED.value if success else DownloadStatusEnum.FAILED.value
            ),
        )
        if finalized.is_not_ok():
            raise RuntimeError(f"Could not finalize the download. {finalized.info()}")
        row = finalized.result()
        history = row.download_status_list
        notification = await Notification.download_async(
            session=session, user_id=claim.user_id, success=success, title=download.title
        )
        if notification.is_not_ok():
            logger.error(f"Download notification failed: {notification.info()}")
        # Commit before broadcasting; an immediate inbox fetch must see the event.
        await session.commit()
        await ws_manager.broadcast_progress_async(
            user_id=claim.user_id,
            download_public_id=row.public_id,
            media_public_id=claim.media_public_id,
            title=download.title,
            subTitle=download.artist,
            status=DownloadStatusEnum(row.status_key),
            progress=100.0 if success else float(history[-1].completed) if history else 0.0,
            date_started=row.date_started,
            date_ended=row.date_ended,
        )

    @staticmethod
    async def _complete_group_async(group_id: int) -> None:
        """Summarize the group once its last download ended."""
        async with db_context.session_scope_async() as session:
            active = await DownloadQueueAccess.group_is_active_async(
                session=session, group_id=group_id
            )
            if active.is_not_ok():
                logger.error(f"Could not check download group {group_id}. {active.info()}")
                return
            if active.result():
                return
            updated = await DownloadAccess.update_download_group_completion(
                session=session, download_group_id=group_id
            )
        if updated.is_not_ok():
            logger.error(f"Error updating download group {group_id}: {updated.message()}")

    async def _clean_streams_forever_async(self) -> None:
        while True:
            try:
                await self.clean_streams_async()
            except Exception:
                logger.exception("Could not remove old live audio; trying again later")
            await asyncio.sleep(STREAM_CLEANUP_SECONDS)

    @staticmethod
    async def clean_streams_async() -> None:
        """Delete live audio that nobody can still be listening to."""
        async with db_context.session_scope_async() as session:
            found = await DownloadStreamAccess.started_before_async(
                session=session,
                before=datetime.now(UTC) - STREAM_RETENTION,
                limit=STREAM_CLEANUP_BATCH,
            )
        if found.is_not_ok():
            logger.error(f"Could not find old live audio. {found.info()}")
            return
        streams = found.result()
        if not streams:
            return
        for stream in streams:
            # A crash can leave one stored part that was never announced.
            for index in range(stream.part_count + 1):
                await ObjectFiles.delete_async(part_key(stream.public_id, index))
        async with db_context.session_scope_async() as session:
            deleted = await DownloadStreamAccess.delete_async(
                session=session, stream_ids=[stream.id for stream in streams]
            )
        if deleted.is_not_ok():
            logger.error(f"Could not forget old live audio. {deleted.info()}")
