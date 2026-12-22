"""Listening streak rules shared by every streak calculation.

A streak is a run of days with listening. A forgiven day (the backend was down for
much of it) neither breaks the run nor adds to it; a day with listening counts
whether or not it was forgiven. Today may still be empty without breaking it.
"""

from collections.abc import Collection, Iterable
from datetime import date, timedelta

DAY = timedelta(days=1)

# Selects forgiven days next to a query's listening days, in one round trip.
FORGIVEN_DAYS_SQL = "SELECT day FROM core.streak_forgiven_day"


def current_streak(
    listen_days: Iterable[date], forgiven_days: Collection[date], today: date
) -> int:
    """Count listening days in the run that reaches today or yesterday."""
    listened = set(listen_days)
    if not listened:
        return 0
    oldest = min(listened)
    day = today if today in listened else today - DAY
    streak = 0
    while day >= oldest:
        if day in listened:
            streak += 1
        elif day not in forgiven_days:
            break
        day -= DAY
    return streak


def longest_streak(listen_days: Iterable[date], forgiven_days: Collection[date]) -> int:
    """Count listening days in the longest run, bridging gaps made only of forgiven days."""
    run = longest = 0
    previous: date | None = None
    for day in sorted(set(listen_days)):
        bridged = previous is not None and _only_forgiven_between(
            start=previous, end=day, forgiven_days=forgiven_days
        )
        run = run + 1 if bridged else 1
        longest = max(longest, run)
        previous = day
    return longest


def _only_forgiven_between(start: date, end: date, forgiven_days: Collection[date]) -> bool:
    day = start + DAY
    while day < end:
        if day not in forgiven_days:
            return False
        day += DAY
    return True
