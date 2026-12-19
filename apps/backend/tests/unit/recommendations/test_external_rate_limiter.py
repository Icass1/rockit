from datetime import UTC, datetime, timedelta
from email.utils import format_datetime
from unittest.mock import patch

from core.framework.externalRecommendation.rateLimiter import RateLimiter
from tests.unit.recommendations.helpers import FakeClock, make_limiter


async def test_waiting_request_checks_a_new_shared_cooldown() -> None:
    clock = FakeClock()

    async def report_rate_limit_while_waiting(seconds: float) -> None:
        limiter.update_from_response(status_code=429, headers={"retry-after": "120"})
        await clock.sleep(seconds)

    limiter = RateLimiter(
        min_interval_seconds=1.0,
        max_wait_seconds=1.2,
        clock=clock,
        sleep=report_rate_limit_while_waiting,
    )
    assert await limiter.acquire_async()
    assert not await limiter.acquire_async()
    assert clock.sleeps == [1.0]
    assert limiter.cooldown_remaining() == 119.0


async def test_retry_after_accepts_an_http_date_and_keeps_the_full_delay() -> None:
    clock = FakeClock()
    limiter = make_limiter(clock)
    now = datetime(2026, 12, 19, 12, tzinfo=UTC)
    resume = format_datetime(now + timedelta(hours=1), usegmt=True)
    with patch(
        "core.framework.externalRecommendation.rateLimiter.time.time", return_value=now.timestamp()
    ):
        limiter.update_from_response(status_code=429, headers={"retry-after": resume})
    assert limiter.cooldown_remaining() == 3600
    assert not await limiter.acquire_async()
