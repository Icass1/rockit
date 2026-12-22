from datetime import UTC, date, datetime, timedelta

from core.access.serverUptimeAccess import ForgivenDay, UptimeInterval
from core.framework.friend.listeningComparison import summarize_listening
from core.framework.serverUptime import downtime_seconds_by_day, forgiven_days
from core.utils.streak import current_streak, longest_streak, streak_state

TODAY = date(2026, 12, 22)
DAY = timedelta(days=1)


def days_ago(*offsets: int) -> list[date]:
    return [TODAY - offsets_day * DAY for offsets_day in offsets]


def at(day: date, hour: int = 0, minute: int = 0) -> datetime:
    return datetime(day.year, day.month, day.day, hour, minute, tzinfo=UTC)


def test_forgiven_day_keeps_a_seven_day_streak_alive_without_counting() -> None:
    listened = days_ago(0, 1, 2, 4, 5, 6, 7)
    assert current_streak(listen_days=listened, forgiven_days=set(), today=TODAY) == 3
    assert current_streak(listen_days=listened, forgiven_days=set(days_ago(3)), today=TODAY) == 7


def test_forgiven_yesterday_still_reaches_today() -> None:
    listened = days_ago(2, 3, 4)
    assert current_streak(listen_days=listened, forgiven_days=set(), today=TODAY) == 0
    assert current_streak(listen_days=listened, forgiven_days=set(days_ago(1)), today=TODAY) == 3


def test_consecutive_forgiven_days_bridge_and_unforgiven_gap_breaks() -> None:
    listened = days_ago(0, 3, 4, 6)
    forgiven = set(days_ago(1, 2))
    assert current_streak(listen_days=listened, forgiven_days=forgiven, today=TODAY) == 3
    assert longest_streak(listen_days=listened, forgiven_days=forgiven) == 3


def test_listening_on_a_forgiven_day_counts_and_empty_history_is_zero() -> None:
    listened = days_ago(0, 1, 2)
    assert current_streak(listen_days=listened, forgiven_days=set(days_ago(1)), today=TODAY) == 3
    assert current_streak(listen_days=[], forgiven_days=set(days_ago(1)), today=TODAY) == 0
    assert longest_streak(listen_days=[], forgiven_days=set()) == 0


def test_without_forgiven_days_rules_are_unchanged() -> None:
    listened = days_ago(1, 2, 5, 6, 7, 8)
    assert current_streak(listen_days=listened, forgiven_days=set(), today=TODAY) == 2
    assert longest_streak(listen_days=listened, forgiven_days=set()) == 4


def test_downtime_merges_overlapping_processes_and_splits_across_midnight() -> None:
    day = date(2026, 12, 20)
    intervals = [
        # Two workers overlap during the morning.
        UptimeInterval(started_at=at(day, 0), last_seen_at=at(day, 6)),
        UptimeInterval(started_at=at(day, 3), last_seen_at=at(day, 8)),
        # Down from 08:00 to 20:00, then up through the next morning.
        UptimeInterval(started_at=at(day, 20), last_seen_at=at(day + DAY, 2)),
    ]
    downtime = downtime_seconds_by_day(intervals=intervals, first_day=day, end_day=day + 2 * DAY)
    assert downtime == {day: 12 * 3600, day + DAY: 22 * 3600}


def test_whole_days_without_any_run_are_fully_down() -> None:
    day = date(2026, 12, 18)
    downtime = downtime_seconds_by_day(intervals=[], first_day=day, end_day=day + 2 * DAY)
    assert downtime == {day: 86_400, day + DAY: 86_400}


def test_only_days_past_the_ratio_are_forgiven() -> None:
    downtime = {date(2026, 12, 18): 21_600, date(2026, 12, 19): 21_599, date(2026, 12, 20): 0}
    assert forgiven_days(downtime=downtime, ratio=0.25) == [
        ForgivenDay(day=date(2026, 12, 18), downtime_seconds=21_600)
    ]


def test_friend_comparison_bridges_forgiven_days() -> None:
    today = datetime(2026, 12, 22, tzinfo=UTC)
    history = {today - offset * DAY: 60_000 for offset in (0, 1, 3, 4)}
    plain = summarize_listening(
        history=history,
        qualified_days={t.date() for t in history},
        start=today - 7 * DAY,
        today=today.date(),
        songs=[],
    )
    forgiving = summarize_listening(
        history=history,
        qualified_days={t.date() for t in history},
        start=today - 7 * DAY,
        today=today.date(),
        songs=[],
        forgiven_days=frozenset({(today - 2 * DAY).date()}),
    )
    assert (plain.currentStreak, plain.longestStreak) == (2, 2)
    assert (forgiving.currentStreak, forgiving.longestStreak) == (4, 4)


def test_shield_cap_week_away_and_no_banked_progress() -> None:
    days = days_ago(*range(8, 70))
    away = streak_state(days, set(), TODAY)
    assert (away.current, away.shields, away.progress) == (62, 0, 0)
    assert streak_state(days, set(), TODAY + DAY).current == 0
    resumed = streak_state([*days, TODAY, TODAY], set(), TODAY)
    assert (resumed.current, resumed.longest, resumed.progress) == (63, 63, 1)


def test_closed_days_only_and_server_outages_are_free() -> None:
    days = days_ago(*range(1, 8))
    assert streak_state(days, set(), TODAY).shields == 1
    assert streak_state(days, set(), TODAY + DAY).shields == 0
    assert streak_state(days, {TODAY}, TODAY + DAY).shields == 1
    assert streak_state(days[:-1], set(), TODAY).progress == 6


def test_shields_earned_before_selected_range_still_protect_the_record() -> None:
    days = days_ago(*range(2, 9), 0)
    result = streak_state(days, set(), TODAY, record_start=TODAY - 2 * DAY)
    assert (result.current, result.longest, result.shields) == (8, 2, 0)
    assert streak_state(days_ago(*range(49)), set(), TODAY).shields == 7
