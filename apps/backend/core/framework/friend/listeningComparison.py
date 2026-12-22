from collections import defaultdict
from datetime import UTC, date, datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.friendListeningAccess import FriendListeningAccess
from core.access.statsAccess import get_streak_days_async
from core.access.statsV2Access import StatsV2Access
from core.responses.friend.friendListeningComparisonResponse import (
    FriendListeningComparisonResponse,
    FriendListeningPoint,
    FriendListeningSummary,
)
from core.responses.statsRankedItemResponse import StatsRankedItemResponse
from core.utils.safeAsyncCall import safe_async
from core.utils.statsRange import parse_range
from core.utils.streak import current_streak, longest_streak
from result import Result, ResultCode

CHART_POINT_LIMIT = 100
MS_PER_MINUTE = 60_000
DAY = timedelta(days=1)


def sample_listening_points(points: list[FriendListeningPoint]) -> list[FriendListeningPoint]:
    """Keep actual samples at the peaks and troughs of both aligned series."""
    if len(points) <= CHART_POINT_LIMIT:
        return points
    windows = (CHART_POINT_LIMIT - 2) // 4
    inner_count = len(points) - 2
    selected = {0, len(points) - 1}
    for window in range(windows):
        first = 1 + window * inner_count // windows
        stop = 1 + (window + 1) * inner_count // windows
        for field in ("myMinutes", "friendMinutes"):
            values = [(getattr(points[i], field), i) for i in range(first, stop)]
            selected.update((min(values)[1], max(values)[1]))
    # When extrema coincide, fill the remaining budget across the whole range.
    remaining = CHART_POINT_LIMIT - len(selected)
    candidates = [i for i in range(1, len(points) - 1) if i not in selected]
    for index in range(remaining):
        selected.add(candidates[(2 * index + 1) * len(candidates) // (2 * remaining)])
    return [points[index] for index in sorted(selected)]


def summarize_listening(
    history: dict[datetime, int],
    start: datetime,
    today: date,
    songs: list[StatsRankedItemResponse],
    qualified_days: set[date],
    forgiven_days: frozenset[date] = frozenset(),
) -> FriendListeningSummary:
    months: dict[datetime, int] = defaultdict(int)
    total = 0
    for timestamp, duration in history.items():
        timestamp = timestamp.astimezone(UTC)
        months[timestamp.replace(day=1, hour=0)] += duration
        if timestamp >= start:
            total += duration

    best_month = max(months, key=lambda month: (months[month], month), default=None)
    return FriendListeningSummary(
        minutes=total / MS_PER_MINUTE,
        currentStreak=current_streak(
            listen_days=qualified_days, forgiven_days=forgiven_days, today=today
        ),
        longestStreak=longest_streak(listen_days=qualified_days, forgiven_days=forgiven_days),
        bestMonth=best_month,
        bestMonthMinutes=months[best_month] / MS_PER_MINUTE if best_month else 0,
        topSongs=songs,
    )


class ListeningComparison:
    @staticmethod
    @safe_async
    async def get_async(
        session: AsyncSession, user_id: int, friend_id: int, period: str
    ) -> Result[FriendListeningComparisonResponse]:
        start, end = parse_range(range_value=period)
        step = timedelta(hours=6) if period == "7d" else DAY
        a_history = await FriendListeningAccess.get_comparison_history_async(
            session=session,
            user_ids=(user_id, friend_id),
            start=start,
            end=end,
            six_hour=period == "7d",
        )
        if a_history.is_not_ok():
            return Result(code=a_history.code(), message=a_history.message())
        history = a_history.result()
        a_days = await get_streak_days_async(session=session, user_ids=[user_id, friend_id])
        if a_days.is_not_ok():
            return Result(code=a_days.code(), message=a_days.message())
        qualified, forgiven = a_days.result()
        mine, theirs = history[user_id], history[friend_id]
        a_my_songs = await StatsV2Access.get_top_songs_async(
            session=session,
            user_id=user_id,
            start_date=start,
            end_date=end,
        )
        if a_my_songs.is_not_ok():
            return Result(code=a_my_songs.code(), message=a_my_songs.message())
        a_friend_songs = await StatsV2Access.get_top_songs_async(
            session=session,
            user_id=friend_id,
            start_date=start,
            end_date=end,
        )
        if a_friend_songs.is_not_ok():
            return Result(code=a_friend_songs.code(), message=a_friend_songs.message())
        points: list[FriendListeningPoint] = []
        cursor = start
        while cursor < end:
            points.append(
                FriendListeningPoint(
                    start=cursor,
                    end=cursor + step,
                    myMinutes=mine.get(cursor, 0) / MS_PER_MINUTE,
                    friendMinutes=theirs.get(cursor, 0) / MS_PER_MINUTE,
                )
            )
            cursor += step
        today = (end - DAY).date()
        return Result(
            code=ResultCode.OK,
            message="OK",
            result=FriendListeningComparisonResponse(
                points=sample_listening_points(points),
                mine=summarize_listening(
                    history=mine,
                    qualified_days=qualified[user_id],
                    start=start,
                    today=today,
                    songs=a_my_songs.result(),
                    forgiven_days=forgiven,
                ),
                friend=summarize_listening(
                    history=theirs,
                    qualified_days=qualified[friend_id],
                    start=start,
                    today=today,
                    songs=a_friend_songs.result(),
                    forgiven_days=forgiven,
                ),
            ),
        )
