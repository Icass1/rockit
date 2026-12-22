from dataclasses import dataclass
from datetime import date, datetime

from sqlalchemy import func, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.serverUptime import ServerUptimeRow
from core.access.db.ormModels.streakForgivenDay import StreakForgivenDayRow
from core.utils.safeAsyncCall import safe_async
from result import Result, ResultCode


@dataclass(frozen=True)
class UptimeInterval:
    started_at: datetime
    last_seen_at: datetime


@dataclass(frozen=True)
class ForgivenDay:
    day: date
    downtime_seconds: int


class ServerUptimeAccess:
    @staticmethod
    @safe_async
    async def start_interval_async(session: AsyncSession, at: datetime) -> Result[int]:
        """Record that a backend process started running at ``at``."""
        row = ServerUptimeRow(started_at=at, last_seen_at=at)
        session.add(row)
        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=row.id)

    @staticmethod
    @safe_async
    async def touch_interval_async(
        session: AsyncSession, interval_id: int, at: datetime
    ) -> ResultCode:
        """Extend a running interval up to its latest heartbeat."""
        await session.execute(
            update(ServerUptimeRow).where(ServerUptimeRow.id == interval_id).values(last_seen_at=at)
        )
        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    @safe_async
    async def get_tracking_bounds_async(
        session: AsyncSession,
    ) -> Result[tuple[datetime | None, datetime | None]]:
        """When uptime tracking began and when any process was last seen alive."""
        row = (
            await session.execute(
                select(
                    func.min(ServerUptimeRow.started_at),
                    func.max(ServerUptimeRow.last_seen_at),
                )
            )
        ).one()
        return Result(code=ResultCode.OK, message="OK", result=(row[0], row[1]))

    @staticmethod
    @safe_async
    async def get_intervals_async(
        session: AsyncSession, start: datetime, end: datetime
    ) -> Result[list[UptimeInterval]]:
        """Every recorded run that overlaps ``[start, end)``."""
        rows = (
            await session.execute(
                select(ServerUptimeRow.started_at, ServerUptimeRow.last_seen_at)
                .where(ServerUptimeRow.started_at < end)
                .where(ServerUptimeRow.last_seen_at > start)
                .order_by(ServerUptimeRow.started_at)
            )
        ).all()
        return Result(
            code=ResultCode.OK,
            message="OK",
            result=[UptimeInterval(started_at=row[0], last_seen_at=row[1]) for row in rows],
        )

    @staticmethod
    @safe_async
    async def add_forgiven_days_async(session: AsyncSession, days: list[ForgivenDay]) -> ResultCode:
        """Store forgiven days in one statement; a day already stored keeps its row."""
        if not days:
            return ResultCode(code=ResultCode.OK, message="OK")
        await session.execute(
            pg_insert(StreakForgivenDayRow)
            .values([{"day": day.day, "downtime_seconds": day.downtime_seconds} for day in days])
            .on_conflict_do_nothing(index_elements=[StreakForgivenDayRow.day])
        )
        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    @safe_async
    async def get_forgiven_days_async(session: AsyncSession) -> Result[frozenset[date]]:
        """Every day on which a listening streak does not break."""
        rows = (await session.execute(select(StreakForgivenDayRow.day))).scalars().all()
        return Result(code=ResultCode.OK, message="OK", result=frozenset(rows))
