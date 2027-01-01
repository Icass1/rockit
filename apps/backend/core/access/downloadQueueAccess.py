"""core.download as a work queue shared by the backend and the downloader service."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import and_, case, exists, or_, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.download import DownloadRow
from core.access.db.ormModels.downloadGroup import DownloadGroupRow
from core.access.db.ormModels.media import CoreMediaRow
from core.enums.downloadStatusEnum import TERMINAL_DOWNLOAD_STATUS_KEYS, DownloadStatusEnum
from core.framework.models.claimedDownload import ClaimedDownload
from core.utils.safeAsyncCall import safe_async
from result import Result, ResultCode

DOWNLOAD_QUEUE_CHANNEL = "rockit_download_queue"


class DownloadQueueAccess:
    @staticmethod
    @safe_async
    async def notify_async(session: AsyncSession) -> ResultCode:
        """Wake the downloader when this transaction commits."""
        await session.execute(
            text("SELECT pg_notify(:channel, '')"), {"channel": DOWNLOAD_QUEUE_CHANNEL}
        )
        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    @safe_async
    async def claim_next_async(
        session: AsyncSession,
        worker_id: str,
        lease_seconds: float,
        busy_provider_ids: list[int],
        play_only: bool = False,
    ) -> Result[list[ClaimedDownload]]:
        """Take the next runnable download, or none, skipping rows being claimed elsewhere.

        Downloads someone wants to hear come first, newest first, then the oldest. A download whose
        worker stopped renewing its lease counts as one more attempt.
        """
        now = datetime.now(UTC)
        running = DownloadRow.status_key == DownloadStatusEnum.IN_PROGRESS.value
        statement = (
            select(DownloadRow, CoreMediaRow.public_id, CoreMediaRow.provider_id)
            .join(CoreMediaRow, CoreMediaRow.id == DownloadRow.media_id)
            .where(
                DownloadRow.status_key.not_in(TERMINAL_DOWNLOAD_STATUS_KEYS),
                or_(
                    and_(
                        ~running,
                        or_(DownloadRow.available_at.is_(None), DownloadRow.available_at <= now),
                    ),
                    and_(
                        running,
                        or_(
                            DownloadRow.lease_expires_at.is_(None),
                            DownloadRow.lease_expires_at <= now,
                        ),
                    ),
                ),
            )
            .order_by(
                DownloadRow.play_requested.desc(),
                # After skipping several songs, the last one is the one being waited for.
                case((DownloadRow.play_requested, -DownloadRow.id), else_=DownloadRow.id),
            )
            .limit(1)
            .with_for_update(of=DownloadRow, skip_locked=True)
        )
        if play_only:
            statement = statement.where(DownloadRow.play_requested)
        if busy_provider_ids:
            statement = statement.where(CoreMediaRow.provider_id.not_in(busy_provider_ids))
        found = (await session.execute(statement)).first()
        if found is None:
            return Result(code=ResultCode.OK, message="OK", result=[])
        download, media_public_id, provider_id = found
        user_id = await session.scalar(
            select(DownloadGroupRow.user_id).where(
                DownloadGroupRow.id == download.download_group_id
            )
        )
        if user_id is None:
            return Result(code=ResultCode.NOT_FOUND, message="Download group not found")
        if download.status_key == DownloadStatusEnum.IN_PROGRESS.value:
            download.retry_count += 1
        download.status_key = DownloadStatusEnum.IN_PROGRESS.value
        download.worker_id = worker_id
        download.lease_expires_at = now + timedelta(seconds=lease_seconds)
        download.available_at = None
        await session.flush()
        claim = ClaimedDownload(
            download_id=download.id,
            download_public_id=download.public_id,
            download_group_id=download.download_group_id,
            user_id=user_id,
            media_public_id=media_public_id,
            provider_id=provider_id,
            retry_count=download.retry_count,
            replace_existing=download.replace_existing,
            play_requested=download.play_requested,
        )
        return Result(code=ResultCode.OK, message="OK", result=[claim])

    @staticmethod
    @safe_async
    async def renew_async(
        session: AsyncSession, worker_id: str, download_ids: list[int], lease_seconds: float
    ) -> Result[set[int]]:
        """Extend this worker's leases, returning the downloads it still owns."""
        owned = await session.scalars(
            update(DownloadRow)
            .where(
                DownloadRow.id.in_(download_ids),
                DownloadRow.worker_id == worker_id,
                DownloadRow.status_key == DownloadStatusEnum.IN_PROGRESS.value,
            )
            .values(lease_expires_at=datetime.now(UTC) + timedelta(seconds=lease_seconds))
            .returning(DownloadRow.id)
            .execution_options(synchronize_session=False)
        )
        return Result(code=ResultCode.OK, message="OK", result=set(owned.all()))

    @staticmethod
    @safe_async
    async def lock_owned_async(
        session: AsyncSession, worker_id: str, download_id: int
    ) -> Result[bool]:
        """Lock a download before finishing it; False once it was cancelled or reclaimed."""
        owned = await session.scalar(
            select(DownloadRow.id)
            .where(
                DownloadRow.id == download_id,
                DownloadRow.worker_id == worker_id,
                DownloadRow.status_key == DownloadStatusEnum.IN_PROGRESS.value,
            )
            .with_for_update()
        )
        return Result(code=ResultCode.OK, message="OK", result=owned is not None)

    @staticmethod
    @safe_async
    async def schedule_retry_async(
        session: AsyncSession, download_id: int, retry_count: int, delay_seconds: float
    ) -> ResultCode:
        """Return a failed download to the queue, claimable after the delay."""
        await session.execute(
            update(DownloadRow)
            .where(DownloadRow.id == download_id)
            .values(
                status_key=DownloadStatusEnum.RETRYING.value,
                retry_count=retry_count,
                available_at=datetime.now(UTC) + timedelta(seconds=delay_seconds),
                play_requested=False,
                worker_id=None,
                lease_expires_at=None,
            )
            .execution_options(synchronize_session=False)
        )
        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    @safe_async
    async def release_async(session: AsyncSession, worker_id: str) -> ResultCode:
        """Return everything this worker was running to the queue, e.g. on shutdown."""
        await session.execute(
            update(DownloadRow)
            .where(
                DownloadRow.worker_id == worker_id,
                DownloadRow.status_key == DownloadStatusEnum.IN_PROGRESS.value,
            )
            .values(
                status_key=DownloadStatusEnum.PENDING.value,
                worker_id=None,
                lease_expires_at=None,
            )
            .execution_options(synchronize_session=False)
        )
        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    @safe_async
    async def group_is_active_async(session: AsyncSession, group_id: int) -> Result[bool]:
        """Whether any download of the group is still unfinished."""
        active = await session.scalar(
            select(
                exists().where(
                    DownloadRow.download_group_id == group_id,
                    DownloadRow.status_key.not_in(TERMINAL_DOWNLOAD_STATUS_KEYS),
                )
            )
        )
        return Result(code=ResultCode.OK, message="OK", result=bool(active))
