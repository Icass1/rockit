import asyncio
import unittest
from datetime import timedelta
from typing import Any
from unittest import mock

import tests  # noqa: F401  # pyright: ignore[reportUnusedImport]  (test env setup)
from core.framework.externalRecommendation.externalRecommendations import (
    MAX_CONCURRENT_REFRESHES,
    ExternalRecommendations,
)
from core.framework.models.recommendation import (
    EExternalStatus,
    ERecommendationContextKind,
    ExternalRecommendationContext,
    ExternalRecommendationResult,
    ExternalSuggestion,
    SeedTrack,
)
from core.framework.provider.baseExternalRecommendationProvider import (
    BaseExternalRecommendationProvider,
)
from core.framework.recommendationRanking import RecommendationRanking
from result import Result, ResultCode
from tests.unit.recommendations.helpers import FakeClock

CACHE_ACCESS = (
    "core.framework.externalRecommendation.externalRecommendations."
    "ExternalRecommendationCacheAccess"
)

CONTEXT = ExternalRecommendationContext(
    kind=ERecommendationContextKind.USER,
    seed=SeedTrack(artist_name="Seed", track_name="Song"),
)


class FakeProvider(BaseExternalRecommendationProvider):
    def __init__(
        self,
        key: str,
        result: Result[list[ExternalSuggestion]] | None = None,
        delay: float = 0.0,
        raises: bool = False,
        configured: bool = True,
        serves: bool = True,
    ) -> None:
        self.key = key
        self.display_name = key.title()
        self._result = result
        self._delay = delay
        self._raises = raises
        self._configured = configured
        self._serves = serves
        self.calls = 0

    def is_configured(self) -> bool:
        return self._configured

    def can_serve(self, context: ExternalRecommendationContext) -> bool:
        return self._serves

    def cache_key(self, context: ExternalRecommendationContext) -> str:
        return f"{self.key}|test"

    async def get_suggestions_async(
        self, context: ExternalRecommendationContext, limit: int
    ) -> Result[list[ExternalSuggestion]]:
        self.calls += 1
        if self._delay:
            await asyncio.sleep(self._delay)
        if self._raises:
            raise RuntimeError("provider bug")
        assert self._result is not None
        return self._result


def ok(*tracks: tuple[str, str]) -> Result[list[ExternalSuggestion]]:
    return Result(
        code=ResultCode.OK,
        message="OK",
        result=[ExternalSuggestion(artist_name=a, track_name=t) for a, t in tracks],
    )


def failure(code: int = ResultCode.GENERAL_ERROR) -> Result[list[ExternalSuggestion]]:
    return Result(code=code, message="boom")


class ExternalRecommendationsTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self.cache: dict[str, list[dict[str, Any]]] = {}
        self.cache_age = timedelta(0)

        async def get_cached(
            session: object, cache_key: str
        ) -> Result[tuple[list[dict[str, Any]], timedelta]]:
            if cache_key not in self.cache:
                return Result(code=ResultCode.NOT_FOUND, message="miss")
            return Result(
                code=ResultCode.OK,
                message="OK",
                result=(self.cache[cache_key], self.cache_age),
            )

        async def set_cached(
            session: object, cache_key: str, suggestions: list[dict[str, Any]]
        ) -> Result[bool]:
            self.cache[cache_key] = suggestions
            return Result(code=ResultCode.OK, message="OK", result=True)

        patcher = mock.patch(CACHE_ACCESS)
        self.cache_access = patcher.start()
        self.addCleanup(patcher.stop)
        self.cache_access.get_cached_async.side_effect = get_cached
        self.cache_access.set_cached_async.side_effect = set_cached
        self.clock = FakeClock()

    def orchestrator(
        self, *providers: BaseExternalRecommendationProvider, timeout: float = 1.0
    ) -> ExternalRecommendations:
        return ExternalRecommendations(
            providers=list(providers),
            cache_hours=24,
            timeout_seconds=timeout,
            clock=self.clock,
        )

    async def run_orchestrator(
        self, orchestrator: ExternalRecommendations, limit: int = 5
    ) -> ExternalRecommendationResult:
        return await orchestrator.get_suggestions_async(
            session=mock.MagicMock(),
            context=CONTEXT,
            limit=limit,
            exclude_keys={RecommendationRanking.suggestion_key("Seed", "Song")},
        )

    async def test_first_provider_success_wins(self) -> None:
        first = FakeProvider("first", ok(("A", "One")))
        second = FakeProvider("second", ok(("B", "Two")))
        result = await self.run_orchestrator(self.orchestrator(first, second))
        self.assertEqual(result.status, EExternalStatus.OK)
        self.assertEqual(result.provider_name, "First")
        self.assertEqual([s.track_name for s in result.suggestions], ["One"])
        self.assertEqual(second.calls, 0)

    async def test_every_failure_kind_falls_back_to_the_next_provider(self) -> None:
        failing_providers = {
            "http error": FakeProvider("bad", failure()),
            "rate limited": FakeProvider("bad", failure(ResultCode.RATE_LIMITED)),
            "not found": FakeProvider("bad", failure(ResultCode.NOT_FOUND)),
            "raises": FakeProvider("bad", raises=True),
            "timeout": FakeProvider("bad", ok(("X", "Late")), delay=5),
        }
        for name, bad in failing_providers.items():
            with self.subTest(failure=name):
                self.cache.clear()
                fallback = FakeProvider("fallback", ok(("B", "Two")))
                result = await self.run_orchestrator(self.orchestrator(bad, fallback, timeout=0.05))
                self.assertEqual(result.status, EExternalStatus.OK)
                self.assertEqual(result.provider_name, "Fallback")
                self.assertEqual(fallback.calls, 1)

    async def test_empty_or_unusable_answers_fall_back_too(self) -> None:
        empty = FakeProvider("empty", ok())
        only_seed = FakeProvider("seedonly", ok(("Seed", "Song"), ("", "x")))
        fallback = FakeProvider("fallback", ok(("B", "Two")))
        result = await self.run_orchestrator(self.orchestrator(empty, only_seed, fallback))
        self.assertEqual(result.provider_name, "Fallback")

    async def test_all_failing_reports_unavailable(self) -> None:
        result = await self.run_orchestrator(
            self.orchestrator(FakeProvider("a", failure()), FakeProvider("b", failure()))
        )
        self.assertEqual(result.status, EExternalStatus.UNAVAILABLE)
        self.assertEqual(result.suggestions, [])

    async def test_answered_but_empty_reports_empty(self) -> None:
        result = await self.run_orchestrator(
            self.orchestrator(FakeProvider("a", failure()), FakeProvider("b", ok()))
        )
        self.assertEqual(result.status, EExternalStatus.EMPTY)

    async def test_no_eligible_provider_is_disabled_and_makes_no_calls(self) -> None:
        unconfigured = FakeProvider("a", ok(("A", "One")), configured=False)
        cannot_serve = FakeProvider("b", ok(("B", "Two")), serves=False)
        result = await self.run_orchestrator(self.orchestrator(unconfigured, cannot_serve))
        self.assertEqual(result.status, EExternalStatus.DISABLED)
        self.assertEqual(unconfigured.calls + cannot_serve.calls, 0)
        result = await self.run_orchestrator(self.orchestrator())
        self.assertEqual(result.status, EExternalStatus.DISABLED)

    async def test_successful_answers_are_cached(self) -> None:
        provider = FakeProvider("a", ok(("A", "One")))
        orchestrator = self.orchestrator(provider)
        await self.run_orchestrator(orchestrator)
        result = await self.run_orchestrator(orchestrator)
        self.assertEqual(provider.calls, 1)
        self.assertEqual([s.track_name for s in result.suggestions], ["One"])

    async def test_artwork_survives_cache_roundtrip_and_legacy_rows_still_work(self) -> None:
        provider = FakeProvider(
            "art",
            Result(
                code=ResultCode.OK,
                message="OK",
                result=[
                    ExternalSuggestion(
                        artist_name="Artist",
                        track_name="Song",
                        image_url="https://covers.example/cover.jpg",
                    )
                ],
            ),
        )
        orchestrator = self.orchestrator(provider)
        await self.run_orchestrator(orchestrator)
        cached = await self.run_orchestrator(orchestrator)
        self.assertEqual(cached.suggestions[0].image_url, "https://covers.example/cover.jpg")
        self.assertEqual(provider.calls, 1)
        del self.cache["art|test"][0]["image_url"]
        legacy = await self.run_orchestrator(orchestrator)
        self.assertIsNone(legacy.suggestions[0].image_url)
        self.assertEqual(provider.calls, 1)

    async def test_stale_cache_is_refreshed(self) -> None:
        provider = FakeProvider("a", ok(("A", "One")))
        orchestrator = self.orchestrator(provider)
        await self.run_orchestrator(orchestrator)
        self.cache_age = timedelta(hours=25)
        await self.run_orchestrator(orchestrator)
        self.assertEqual(provider.calls, 2)

    async def test_rate_limit_preserves_stale_suggestions_until_refresh_can_resume(self) -> None:
        self.cache["a|test"] = [{"artist_name": "A", "track_name": "Cached"}]
        self.cache_age = timedelta(hours=25)
        provider = FakeProvider("a", failure(ResultCode.RATE_LIMITED))
        orchestrator = self.orchestrator(provider)

        for _ in range(2):
            cached = await self.run_orchestrator(orchestrator)
            self.assertEqual([song.track_name for song in cached.suggestions], ["Cached"])
        self.assertEqual(provider.calls, 1)
        self.cache_access.set_cached_async.assert_not_called()

        self.clock.now += 16
        self.cache_age = timedelta(days=9)
        expired = await self.run_orchestrator(orchestrator)
        self.assertEqual(expired.status, EExternalStatus.UNAVAILABLE)
        self.assertEqual(provider.calls, 2)

    async def test_cold_cache_burst_limits_waiters_per_provider(self) -> None:
        started = asyncio.Event()
        release = asyncio.Event()
        calls = 0

        async def hold_provider(
            *_args: object, **_kwargs: object
        ) -> Result[list[ExternalSuggestion]]:
            nonlocal calls
            calls += 1
            if calls == MAX_CONCURRENT_REFRESHES:
                started.set()
            await release.wait()
            return ok(("Artist", "Track"))

        provider = FakeProvider("a")
        with mock.patch.object(provider, "get_suggestions_async", side_effect=hold_provider):
            orchestrator = self.orchestrator(provider)
            requests = [
                asyncio.create_task(self.run_orchestrator(orchestrator))
                for _ in range(MAX_CONCURRENT_REFRESHES)
            ]
            try:
                await asyncio.wait_for(started.wait(), timeout=1.0)
                overflow = await self.run_orchestrator(orchestrator)
                self.assertEqual(overflow.status, EExternalStatus.UNAVAILABLE)
            finally:
                release.set()
                await asyncio.gather(*requests)
        self.assertEqual(calls, MAX_CONCURRENT_REFRESHES)

    async def test_empty_answers_expire_sooner(self) -> None:
        provider = FakeProvider("a", ok())
        orchestrator = self.orchestrator(provider)
        await self.run_orchestrator(orchestrator)
        self.cache_age = timedelta(minutes=30)
        await self.run_orchestrator(orchestrator)
        self.assertEqual(provider.calls, 1)
        self.cache_age = timedelta(hours=2)
        await self.run_orchestrator(orchestrator)
        self.assertEqual(provider.calls, 2)

    async def test_failures_are_never_cached_but_back_off_briefly(self) -> None:
        provider = FakeProvider("a", failure())
        orchestrator = self.orchestrator(provider)
        await self.run_orchestrator(orchestrator)
        self.assertEqual(self.cache, {})

        # Within the in-memory back-off window the provider is not hit again.
        await self.run_orchestrator(orchestrator)
        self.assertEqual(provider.calls, 1)

        # Afterwards it is retried.
        self.clock.now += 301
        await self.run_orchestrator(orchestrator)
        self.assertEqual(provider.calls, 2)

    async def test_cache_errors_do_not_break_suggestions(self) -> None:
        db_down: Result[Any] = Result(code=ResultCode.GENERAL_ERROR, message="db down")
        self.cache_access.get_cached_async = mock.AsyncMock(return_value=db_down)
        self.cache_access.set_cached_async = mock.AsyncMock(return_value=db_down)
        result = await self.run_orchestrator(self.orchestrator(FakeProvider("a", ok(("A", "One")))))
        self.assertEqual(result.status, EExternalStatus.OK)

    async def test_malformed_cache_rows_are_ignored(self) -> None:
        self.cache["a|test"] = [
            {"artist_name": "A", "track_name": "One", "score": "x"},
            {"artist_name": 5},
        ]
        provider = FakeProvider("a", ok(("B", "Fresh")))
        result = await self.run_orchestrator(self.orchestrator(provider))
        self.assertEqual([s.track_name for s in result.suggestions], ["One"])
        self.assertEqual(provider.calls, 0)

    def test_production_uses_the_registry_after_provider_discovery(self) -> None:
        from core.framework import providers

        configured = ExternalRecommendations()
        with mock.patch.object(providers, "get_recommendation_providers", return_value=[]):
            self.assertEqual(configured.providers, [])
        discovered = FakeProvider("discovered")
        with mock.patch.object(
            providers, "get_recommendation_providers", return_value=[discovered]
        ):
            self.assertEqual(configured.providers, [discovered])

    def test_registry_selects_capabilities_without_concrete_provider_names(
        self,
    ) -> None:
        from core.framework.provider.baseProvider import BaseProvider
        from core.framework.providers.providers import Providers

        registry = Providers()
        discovered = FakeProvider("new-integration")
        with mock.patch.object(registry, "_providers", [BaseProvider(), discovered]):
            self.assertEqual(registry.get_recommendation_providers(), [discovered])
            self.assertEqual(registry.get_media_providers(), [])


if __name__ == "__main__":
    unittest.main()
