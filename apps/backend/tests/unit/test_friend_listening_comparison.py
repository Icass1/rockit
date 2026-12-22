from datetime import UTC, datetime, timedelta

from core.framework.friend.listeningComparison import sample_listening_points, summarize_listening
from core.responses.friend.friendListeningComparisonResponse import FriendListeningPoint


def test_year_selects_exact_dates_for_both_people_and_keeps_extrema() -> None:
    start = datetime(2026, 1, 1, tzinfo=UTC)
    source = [
        FriendListeningPoint(
            start=start + timedelta(days=index),
            end=start + timedelta(days=index + 1),
            myMinutes=972 if index == 52 else (0 if index == 51 else 19),
            friendMinutes=1231 if index == 188 else (0 if index == 187 else 20),
        )
        for index in range(365)
    ]
    sampled = sample_listening_points(source)
    assert len(sampled) == 100
    assert sampled[0] == source[0] and sampled[-1] == source[-1]
    assert all(point in source for point in sampled)
    assert all(source[index] in sampled for index in (51, 52, 187, 188))
    assert [point.start for point in sampled] == sorted({point.start for point in sampled})
    assert sample_listening_points(source[:30]) == source[:30]


def test_records_include_full_history_but_totals_only_include_selected_period() -> None:
    today = datetime(2026, 12, 17, tzinfo=UTC)
    history = {
        today - timedelta(days=30): 6_000_000,
        today - timedelta(days=29): 3_600_000,
        today - timedelta(days=28): 3_600_000,
        today - timedelta(days=2): 60_000,
        today - timedelta(days=1): 120_000,
        today - timedelta(days=1, hours=-6): 60_000,
    }
    summary = summarize_listening(
        history, today - timedelta(days=7), today.date(), [], {t.date() for t in history}
    )
    assert summary.minutes == 4
    assert (summary.currentStreak, summary.longestStreak) == (2, 3)
    assert summary.bestMonth == datetime(2026, 11, 1, tzinfo=UTC)
    assert summary.bestMonthMinutes == 220
