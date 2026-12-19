from datetime import datetime
from typing import Any

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from core.utils.safeAsyncCall import safe_async
from result import Result, ResultCode
from spotifyScrapper.access.db.ormModels.chartSnapshot import SpotifyChartSnapshotRow


class SpotifyChartAccess:
    @staticmethod
    @safe_async
    async def get_covers_async(session: AsyncSession) -> Result[dict[str, str]]:
        rows = await session.execute(
            select(SpotifyChartSnapshotRow.playlist_id, SpotifyChartSnapshotRow.cover)
        )
        return Result(code=ResultCode.OK, message="OK", result=dict(rows.tuples().all()))

    @staticmethod
    @safe_async
    async def get_tracks_async(
        session: AsyncSession, playlist_id: str
    ) -> Result[list[dict[str, Any]]]:
        tracks = await session.scalar(
            select(SpotifyChartSnapshotRow.tracks).where(
                SpotifyChartSnapshotRow.playlist_id == playlist_id
            )
        )
        return Result(code=ResultCode.OK, message="OK", result=tracks or [])

    @staticmethod
    @safe_async
    async def claim_async(
        session: AsyncSession, playlist_id: str, now: datetime, retry_at: datetime
    ) -> Result[bool]:
        """Claim a due refresh across workers without keeping a transaction open on Spotify."""
        statement = insert(SpotifyChartSnapshotRow).values(
            playlist_id=playlist_id, next_refresh_at=retry_at, cover="", tracks=[]
        )
        claimed = await session.scalar(
            statement.on_conflict_do_update(
                index_elements=[SpotifyChartSnapshotRow.playlist_id],
                set_={"next_refresh_at": retry_at},
                where=SpotifyChartSnapshotRow.next_refresh_at <= now,
            ).returning(SpotifyChartSnapshotRow.playlist_id)
        )
        return Result(code=ResultCode.OK, message="OK", result=claimed is not None)

    @staticmethod
    @safe_async
    async def save_async(
        session: AsyncSession,
        playlist_id: str,
        claimed_until: datetime,
        next_refresh_at: datetime,
        cover: str,
        tracks: list[dict[str, Any]],
    ) -> Result[bool]:
        saved = await session.scalar(
            update(SpotifyChartSnapshotRow)
            .where(
                SpotifyChartSnapshotRow.playlist_id == playlist_id,
                SpotifyChartSnapshotRow.next_refresh_at == claimed_until,
            )
            .values(cover=cover, tracks=tracks, next_refresh_at=next_refresh_at)
            .returning(SpotifyChartSnapshotRow.playlist_id)
        )
        return Result(code=ResultCode.OK, message="OK", result=saved is not None)
