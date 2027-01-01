"""Audio that can be heard while its download is still running."""

from datetime import datetime

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.download import DownloadRow
from core.access.db.ormModels.downloadGroup import DownloadGroupRow
from core.access.db.ormModels.downloadStream import DownloadStreamRow
from core.access.db.ormModels.media import CoreMediaRow
from core.enums.downloadStatusEnum import TERMINAL_DOWNLOAD_STATUS_KEYS
from core.enums.downloadStreamStatusEnum import DownloadStreamStatusEnum
from core.framework.models.downloadStreamState import DownloadStreamState
from core.utils.createId import create_id
from core.utils.safeAsyncCall import safe_async
from result import Result, ResultCode


class DownloadStreamAccess:
    @staticmethod
    @safe_async
    async def request_play_async(
        session: AsyncSession, media_public_id: str, user_id: int
    ) -> Result[str]:
        """Ask for the running download of this media to be heard, returning its public id.

        Downloads are shared: another user's running download is as good as a new one.
        """
        download = await session.scalar(
            select(DownloadRow)
            .join(CoreMediaRow, CoreMediaRow.id == DownloadRow.media_id)
            .join(DownloadGroupRow, DownloadGroupRow.id == DownloadRow.download_group_id)
            .where(
                CoreMediaRow.public_id == media_public_id,
                DownloadRow.status_key.not_in(TERMINAL_DOWNLOAD_STATUS_KEYS),
            )
            .order_by((DownloadGroupRow.user_id == user_id).desc(), DownloadRow.id)
            .limit(1)
            .with_for_update(of=DownloadRow)
        )
        if download is None:
            return Result(code=ResultCode.NOT_FOUND, message="Media is not being downloaded")
        download.play_requested = True
        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=download.public_id)

    @staticmethod
    @safe_async
    async def is_play_requested_async(session: AsyncSession, download_id: int) -> Result[bool]:
        """Whether someone asked to hear this download."""
        requested = await session.scalar(
            select(DownloadRow.play_requested).where(DownloadRow.id == download_id)
        )
        return Result(code=ResultCode.OK, message="OK", result=bool(requested))

    @staticmethod
    @safe_async
    async def latest_public_id_async(session: AsyncSession, group_id: int) -> Result[str]:
        """The newest download of a group."""
        public_id = await session.scalar(
            select(DownloadRow.public_id)
            .where(DownloadRow.download_group_id == group_id)
            .order_by(DownloadRow.id.desc())
            .limit(1)
        )
        if public_id is None:
            return Result(code=ResultCode.NOT_FOUND, message="Download not found")
        return Result(code=ResultCode.OK, message="OK", result=public_id)

    @staticmethod
    @safe_async
    async def state_async(
        session: AsyncSession, download_public_id: str
    ) -> Result[DownloadStreamState]:
        """Read a download together with its newest stream."""
        row = (
            await session.execute(
                select(
                    DownloadRow.status_key,
                    CoreMediaRow.public_id,
                    DownloadStreamRow.public_id,
                    DownloadStreamRow.status,
                    DownloadStreamRow.part_count,
                )
                .join(CoreMediaRow, CoreMediaRow.id == DownloadRow.media_id)
                .outerjoin(
                    DownloadStreamRow,
                    DownloadStreamRow.id
                    == select(func.max(DownloadStreamRow.id))
                    .where(DownloadStreamRow.download_id == DownloadRow.id)
                    .correlate(DownloadRow)
                    .scalar_subquery(),
                )
                .where(DownloadRow.public_id == download_public_id)
            )
        ).first()
        if row is None:
            return Result(code=ResultCode.NOT_FOUND, message="Download not found")
        return Result(
            code=ResultCode.OK,
            message="OK",
            result=DownloadStreamState(
                status_key=row[0],
                media_public_id=row[1],
                stream_public_id=row[2],
                stream_status=row[3],
                part_count=row[4] or 0,
            ),
        )

    @staticmethod
    @safe_async
    async def create_async(session: AsyncSession, download_id: int) -> Result[DownloadStreamRow]:
        """Start the stream of one download attempt."""
        row = DownloadStreamRow(public_id=create_id(32), download_id=download_id)
        session.add(row)
        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=row)

    @staticmethod
    @safe_async
    async def set_part_count_async(
        session: AsyncSession, stream_id: int, part_count: int
    ) -> ResultCode:
        """Publish the parts stored so far."""
        await session.execute(
            update(DownloadStreamRow)
            .where(DownloadStreamRow.id == stream_id)
            .values(part_count=part_count)
        )
        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    @safe_async
    async def set_status_async(
        session: AsyncSession, stream_id: int, status: DownloadStreamStatusEnum
    ) -> ResultCode:
        """Record that no more parts will follow, and whether the audio is whole."""
        await session.execute(
            update(DownloadStreamRow)
            .where(DownloadStreamRow.id == stream_id)
            .values(status=status.value)
        )
        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    @safe_async
    async def started_before_async(
        session: AsyncSession, before: datetime, limit: int
    ) -> Result[list[DownloadStreamRow]]:
        """Streams old enough that nobody is still listening to them."""
        rows = await session.scalars(
            select(DownloadStreamRow)
            .where(DownloadStreamRow.date_added < before)
            .order_by(DownloadStreamRow.id)
            .limit(limit)
        )
        return Result(code=ResultCode.OK, message="OK", result=list(rows.all()))

    @staticmethod
    @safe_async
    async def delete_async(session: AsyncSession, stream_ids: list[int]) -> ResultCode:
        """Forget streams whose parts were removed."""
        await session.execute(delete(DownloadStreamRow).where(DownloadStreamRow.id.in_(stream_ids)))
        return ResultCode(code=ResultCode.OK, message="OK")
