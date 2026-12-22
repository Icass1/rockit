"""Replay qualified listening days so every streak surface shares one shield balance."""

from collections.abc import Collection, Iterable
from dataclasses import dataclass
from datetime import date, timedelta

SHIELD_GOAL = 7
SHIELD_LIMIT = 7
FORGIVEN_DAYS_SQL = "SELECT day FROM core.streak_forgiven_day"


@dataclass(frozen=True)
class StreakState:
    current: int
    longest: int
    shields: int
    progress: int
    protected_days: tuple[date, ...]


def streak_state(
    listen_days: Iterable[date],
    forgiven_days: Collection[date],
    today: date,
    record_start: date | None = None,
    record_end: date | None = None,
) -> StreakState:
    """Only real listening earns credit. Replay earlier days even for a scoped record."""
    current = longest = scoped = shields = progress = 0
    protected: list[date] = []
    previous: date | None = None

    def settle(last: date, until: date) -> None:
        nonlocal current, scoped, shields
        while (until - last).days > 1:
            last += timedelta(days=1)
            if last in forgiven_days:
                continue
            if shields == 0:
                current = scoped = 0
                break
            shields -= 1
            if (today - last).days <= SHIELD_LIMIT:
                protected.append(last)

    for day in sorted(set(listen_days)):
        if day > today:
            break
        if previous is not None:
            settle(previous, day)
        current += 1
        if (record_start is None or day >= record_start) and (
            record_end is None or day < record_end
        ):
            scoped += 1
            longest = max(longest, scoped)
        if shields < SHIELD_LIMIT:
            progress += 1
            if progress == SHIELD_GOAL:
                shields += 1
                progress = 0
        previous = day

    # Today is still open. Only settle completed days since the last listen.
    if previous is not None and previous < today:
        settle(previous, today)
    return StreakState(current, longest, shields, progress, tuple(protected))


def current_streak(
    listen_days: Iterable[date], forgiven_days: Collection[date], today: date
) -> int:
    return streak_state(listen_days, forgiven_days, today).current


def longest_streak(listen_days: Iterable[date], forgiven_days: Collection[date]) -> int:
    days = set(listen_days)
    return streak_state(days, forgiven_days, max(days, default=date.min)).longest
