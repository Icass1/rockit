from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime, time, timedelta

import pytest
from sqlalchemy import func, insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from config import settings
from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.notification import NotificationRow
from core.access.db.ormModels.serverUptime import ServerUptimeRow
from core.access.db.ormModels.song import CoreSongRow
from core.access.db.ormModels.user_media_listen_interval import UserMediaListenIntervalRow
from core.access.db.ormModels.user_media_listened import UserMediaListenedRow
from core.access.serverUptimeAccess import ForgivenDay, ServerUptimeAccess
from core.access.statsAccess import get_streak_days_async, get_streaks_for_users_async
from core.access.statsV2Access import StatsV2Access
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.framework import serverUptime
from core.framework.stats import Stats
from core.framework.statsV2 import StatsV2

pytestmark = pytest.mark.integration

DAY = timedelta(days=1)


def noon(days_ago: int) -> datetime:
    today = datetime.now(UTC).date()
    return datetime.combine(today - days_ago * DAY, time(12), tzinfo=UTC)


async def test_every_streak_query_bridges_a_forgiven_day(database: AsyncSession) -> None:
    await database.execute(
        insert(CoreMediaRow),
        {
            "id": 51,
            "public_id": "streak-song",
            "provider_id": 1,
            "media_type_key": MediaTypeEnum.SONG.value,
        },
    )
    await database.execute(
        insert(CoreSongRow),
        {
            "id": 51,
            "name": "Streak song",
            "duration_ms": 180_000,
            "disc_number": 1,
            "track_number": 1,
        },
    )
    listened_days = (0, 1, 2, 4, 5, 6, 7)
    await database.execute(
        insert(UserMediaListenedRow),
        [{"user_id": 1, "media_id": 51, "date_added": noon(days)} for days in (3,)],
    )
    await database.execute(
        insert(UserMediaListenIntervalRow),
        [
            {
                "user_id": 1,
                "media_id": 51,
                "date_added": noon(days),
                "time_ms_start": 0,
                "time_ms_end": 210_000,
            }
            for days in listened_days
        ],
    )

    a_v2 = await StatsV2Access.get_current_streak_async(session=database, user_id=1)
    a_insights = await StatsV2Access.get_insights_async(
        session=database,
        user_id=1,
        start_date=noon(30),
        end_date=noon(-1),
        timezone_offset_minutes=0,
    )
    assert a_v2.is_ok() and a_v2.result() == 3
    assert a_insights.is_ok() and a_insights.result().longestStreak == 4

    forgiven = ForgivenDay(day=noon(3).date(), downtime_seconds=86_400)
    for _ in range(2):
        stored = await ServerUptimeAccess.add_forgiven_days_async(session=database, days=[forgiven])
        assert stored.is_ok(), stored.message()

    a_v2 = await StatsV2Access.get_current_streak_async(session=database, user_id=1)
    a_friends = await get_streaks_for_users_async(database, [1, 2])
    a_insights = await StatsV2Access.get_insights_async(
        session=database,
        user_id=1,
        start_date=noon(30),
        end_date=noon(-1),
        timezone_offset_minutes=0,
    )
    for result in (a_v2, a_friends, a_insights):
        assert result.is_ok(), result.info()
    assert a_v2.result() == 7
    assert a_friends.result() == {1: 7, 2: 0}
    assert a_insights.result().longestStreak == 7
    assert a_insights.result().activeDays == 7


async def test_monitor_forgives_the_days_the_backend_was_down(
    database: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    @asynccontextmanager
    async def test_scope() -> AsyncGenerator[AsyncSession, None]:
        yield database

    monkeypatch.setattr(serverUptime.db_context, "session_scope_async", test_scope)
    today = datetime.now(UTC).date()
    # Up since four days ago, until a crash at 06:00 two days ago.
    await database.execute(
        insert(ServerUptimeRow),
        {
            "started_at": noon(4),
            "last_seen_at": datetime.combine(today - 2 * DAY, time(6), tzinfo=UTC),
        },
    )

    monitor = serverUptime.ServerUptimeMonitor()
    started = await monitor.start_async()
    assert started.is_ok(), started.message()

    a_days = await ServerUptimeAccess.get_forgiven_days_async(session=database)
    assert a_days.is_ok(), a_days.info()
    assert a_days.result() == {today - 2 * DAY, today - DAY}
    runs = (await database.execute(select(func.count()).select_from(ServerUptimeRow))).scalar()
    assert runs == 2


async def test_daily_goal_and_local_midnight(
    database: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await database.execute(
        insert(CoreMediaRow),
        {
            "id": 52,
            "public_id": "goal-song",
            "provider_id": 1,
            "media_type_key": MediaTypeEnum.SONG.value,
        },
    )
    # UTC+1 local midnight
    midnight = noon(5).replace(hour=23)
    await database.execute(
        insert(UserMediaListenIntervalRow),
        [
            {
                "user_id": 1,
                "media_id": 52,
                "date_added": midnight + delta,
                "time_ms_start": 100,
                "time_ms_end": 100 + ms,
            }
            for delta, ms in [
                (-3 * DAY, 90_000),
                (-3 * DAY + timedelta(hours=1), 120_000),
                (-DAY - timedelta(seconds=210, milliseconds=1), 209_999),
                (-timedelta(seconds=210), 1),
                (-timedelta(seconds=1), 210_999),
                (2 * DAY - timedelta(seconds=1), 0),
            ]
        ],
    )

    async def qualified() -> set[date]:
        result = await get_streak_days_async(
            session=database, user_ids=[1], timezone_offset_minutes=-60
        )
        assert result.is_ok(), result.info()
        return result.result()[0][1]

    assert await qualified() == {(midnight - 2 * DAY).date(), midnight.date()}
    monkeypatch.setattr(settings, "STREAK_MIDNIGHT_GRACE_SECONDS", 0)
    assert await qualified() == {(midnight - 2 * DAY).date()}
    monkeypatch.setattr(settings, "STREAK_MIN_LISTEN_SECONDS", 209)
    assert await qualified() == {(midnight + d * DAY).date() for d in (-2, -1, 1)}


async def test_stats_and_friends_share_the_spent_shield(database: AsyncSession) -> None:
    await database.execute(
        insert(CoreMediaRow),
        {
            "id": 53,
            "public_id": "shield-song",
            "provider_id": 1,
            "media_type_key": MediaTypeEnum.SONG.value,
        },
    )
    await database.execute(
        insert(UserMediaListenIntervalRow),
        [
            {
                "user_id": 1,
                "media_id": 53,
                "date_added": noon(offset),
                "time_ms_start": 0,
                "time_ms_end": 210_000,
            }
            for offset in range(2, 9)
        ],
    )
    for _ in range(2):
        summary = await StatsV2.get_summary_async(
            session=database, user_id=1, start_date=noon(3), end_date=noon(-1)
        )
        assert summary.is_ok(), summary.info()
        assert summary.result().currentStreak == 7
        assert summary.result().streakShields == 0
        friends = await get_streaks_for_users_async(database, [1])
        assert friends.result() == {1: 7}
        header = await Stats.get_streak_async(session=database, user_id=1)
        assert header.is_ok() and header.result() == 7
    notices = (
        await database.scalars(
            select(NotificationRow).where(NotificationRow.event_key == "STREAK_SHIELD_USED")
        )
    ).all()
    assert len(notices) == 1
    assert notices[0].user_id == 1
    assert notices[0].destination == {"path": "/stats"}
    assert notices[0].replacements == [{"key": "DATE", "value": noon(1).strftime("%d/%m/%Y")}]
