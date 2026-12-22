"""The backend records its own uptime and forgives streaks on days it was mostly down.

Each process opens an uptime interval when it starts and moves its end forward on
every heartbeat, so a crash loses at most one heartbeat of uptime. Once a UTC day
has ended, the time no interval covered is that day's downtime; a day down for at
least ``STREAK_FORGIVENESS_DOWNTIME_RATIO`` of its length becomes a forgiven day.
"""

import asyncio
from collections.abc import Iterable
from datetime import UTC, date, datetime, time, timedelta

from config import settings
from core.access.db import db_context
from core.access.serverUptimeAccess import ForgivenDay, ServerUptimeAccess, UptimeInterval
from logger import getLogger
from result import ResultCode

logger = getLogger(__name__)

HEARTBEAT_SECONDS = 60.0
DAY = timedelta(days=1)
DAY_SECONDS = int(DAY.total_seconds())


def _day_start(day: date) -> datetime:
    return datetime.combine(day, time.min, tzinfo=UTC)


def downtime_seconds_by_day(
    intervals: Iterable[UptimeInterval], first_day: date, end_day: date
) -> dict[date, int]:
    """Seconds of each UTC day in ``[first_day, end_day)`` that no interval covers."""
    merged: list[tuple[datetime, datetime]] = []
    for interval in sorted(intervals, key=lambda item: item.started_at):
        if merged and interval.started_at <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], interval.last_seen_at))
        else:
            merged.append((interval.started_at, interval.last_seen_at))

    downtime: dict[date, int] = {}
    day = first_day
    while day < end_day:
        start, end = _day_start(day), _day_start(day + DAY)
        covered = sum(
            (min(end, run_end) - max(start, run_start)).total_seconds()
            for run_start, run_end in merged
            if run_start < end and run_end > start
        )
        downtime[day] = max(0, DAY_SECONDS - round(covered))
        day += DAY
    return downtime


def forgiven_days(downtime: dict[date, int], ratio: float) -> list[ForgivenDay]:
    """The days whose downtime reaches ``ratio`` of a day."""
    return [
        ForgivenDay(day=day, downtime_seconds=seconds)
        for day, seconds in sorted(downtime.items())
        if seconds >= ratio * DAY_SECONDS
    ]


class ServerUptimeMonitor:
    def __init__(self) -> None:
        self._interval_id: int | None = None
        # Days before this one (UTC) have been evaluated by this process.
        self._evaluated_until: date | None = None

    async def start_async(self) -> ResultCode:
        """Open this process's uptime interval and evaluate the days since the last run."""
        now = datetime.now(UTC)
        async with db_context.session_scope_async() as session:
            a_bounds = await ServerUptimeAccess.get_tracking_bounds_async(session=session)
            if a_bounds.is_not_ok():
                logger.error(f"Error reading uptime history. {a_bounds.info()}")
                return ResultCode(code=a_bounds.code(), message=a_bounds.message())
            a_interval = await ServerUptimeAccess.start_interval_async(session=session, at=now)
            if a_interval.is_not_ok():
                logger.error(f"Error opening uptime interval. {a_interval.info()}")
                return ResultCode(code=a_interval.code(), message=a_interval.message())
        self._interval_id = a_interval.result()
        _tracking_start, last_seen = a_bounds.result()
        # A first run has no history: days before tracking are never forgiven.
        self._evaluated_until = last_seen.date() if last_seen is not None else now.date()
        evaluated = await self._evaluate_async(today=now.date())
        if evaluated.is_not_ok():
            logger.error(f"Error evaluating downtime at start-up. {evaluated.message()}")
        return ResultCode(code=ResultCode.OK, message="OK")

    async def run_async(self) -> None:
        """Start tracking, then send heartbeats and evaluate each UTC day once it ends."""
        while True:
            try:
                await self._heartbeat_async()
            except Exception:
                logger.exception("Uptime heartbeat failed")
            await asyncio.sleep(HEARTBEAT_SECONDS)

    async def stop_async(self) -> None:
        """Record the moment a clean shutdown ends this process's uptime."""
        if self._interval_id is None:
            return
        async with db_context.session_scope_async() as session:
            touched = await ServerUptimeAccess.touch_interval_async(
                session=session, interval_id=self._interval_id, at=datetime.now(UTC)
            )
        if touched.is_not_ok():
            logger.error(f"Error recording shutdown time. {touched.message()}")

    async def _heartbeat_async(self) -> None:
        if self._interval_id is None:
            started = await self.start_async()
            if started.is_not_ok():
                logger.error(f"Uptime tracking is not running. {started.message()}")
            return
        now = datetime.now(UTC)
        async with db_context.session_scope_async() as session:
            touched = await ServerUptimeAccess.touch_interval_async(
                session=session, interval_id=self._interval_id, at=now
            )
        if touched.is_not_ok():
            logger.error(f"Error recording uptime heartbeat. {touched.message()}")
            return
        evaluated = await self._evaluate_async(today=now.date())
        if evaluated.is_not_ok():
            logger.error(f"Error evaluating downtime. {evaluated.message()}")

    async def _evaluate_async(self, today: date) -> ResultCode:
        """Store the forgiven days among the ended days not yet evaluated."""
        if self._evaluated_until is None or self._evaluated_until >= today:
            return ResultCode(code=ResultCode.OK, message="OK")
        async with db_context.session_scope_async() as session:
            a_bounds = await ServerUptimeAccess.get_tracking_bounds_async(session=session)
            if a_bounds.is_not_ok():
                return ResultCode(code=a_bounds.code(), message=a_bounds.message())
            tracking_start, _last_seen = a_bounds.result()
            if tracking_start is None:
                return ResultCode(code=ResultCode.OK, message="OK")
            # The day tracking began is partly unknown, so it is never forgiven.
            first_day = max(self._evaluated_until, tracking_start.date() + DAY)
            if first_day < today:
                a_intervals = await ServerUptimeAccess.get_intervals_async(
                    session=session, start=_day_start(first_day), end=_day_start(today)
                )
                if a_intervals.is_not_ok():
                    return ResultCode(code=a_intervals.code(), message=a_intervals.message())
                days = forgiven_days(
                    downtime=downtime_seconds_by_day(
                        intervals=a_intervals.result(), first_day=first_day, end_day=today
                    ),
                    ratio=settings.STREAK_FORGIVENESS_DOWNTIME_RATIO,
                )
                stored = await ServerUptimeAccess.add_forgiven_days_async(
                    session=session, days=days
                )
                if stored.is_not_ok():
                    return ResultCode(code=stored.code(), message=stored.message())
                for day in days:
                    logger.info(
                        f"Forgiving listening streaks on {day.day}: the backend was down "
                        f"{day.downtime_seconds // 60} minute(s)."
                    )
        self._evaluated_until = today
        return ResultCode(code=ResultCode.OK, message="OK")


server_uptime_monitor = ServerUptimeMonitor()
