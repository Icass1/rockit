"""Behaviour of the Recommendation framework with the database layer mocked.

These tests check the contract that matters to users: local
recommendations are always served, and Last.fm suggestions only ever add to
them — whatever goes wrong externally.
"""

import unittest
from datetime import UTC, datetime
from unittest import mock

import tests  # noqa: F401  # pyright: ignore[reportUnusedImport]  (test env setup)
from core.framework import recommendation as recommendation_module
from core.framework.externalRecommendation.externalRecommendations import (
    ExternalRecommendations,
)
from core.framework.models.media import MediaModel
from core.framework.models.recommendation import (
    EExternalStatus,
    ExternalSuggestion,
    LocalCandidate,
    SeedTrack,
)
from core.framework.recommendation import Recommendation, RecommendationResult
from core.responses.baseAlbumWithoutSongsResponse import (
    BaseAlbumWithoutSongsResponse,
)
from core.responses.baseArtistResponse import BaseArtistResponse
from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from core.responses.searchResponse import BaseSearchResultsItem
from core.responses.songListResponse import SongListResponse
from result import Result, ResultCode
from tests.unit.recommendations.test_external_recommendations import FakeProvider, failure, ok

MODULE = "core.framework.recommendation"
CACHE_ACCESS = (
    "core.framework.externalRecommendation.externalRecommendations."
    "ExternalRecommendationCacheAccess"
)


def make_song(public_id: str, artist: str = "Artist") -> BaseSongWithAlbumResponse:
    artist_response = BaseArtistResponse(
        provider="Spotify",
        publicId=f"artist-{artist}",
        url="",
        providerUrl="",
        name=artist,
        imageUrl="",
        dominantColor="",
    )
    return BaseSongWithAlbumResponse(
        provider="Spotify",
        publicId=public_id,
        providerUrl="",
        name=f"Song {public_id}",
        artists=[artist_response],
        audioUrl=None,
        downloaded=True,
        imageUrl="",
        dominantColor="",
        duration_ms=1000,
        discNumber=1,
        trackNumber=1,
        album=BaseAlbumWithoutSongsResponse(
            provider="Spotify",
            publicId="album",
            url="",
            providerUrl="",
            name="Album",
            artists=[artist_response],
            releaseDate="2020",
            imageUrl="",
            dominantColor="",
        ),
    )


def ok_result[T](value: T) -> Result[T]:
    return Result(code=ResultCode.OK, message="OK", result=value)


class RecommendationFrameworkTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        recommendation_module._local_result_cache.clear()  # pyright: ignore[reportPrivateUsage]

        # --- user history -------------------------------------------------
        self.recent: list[str] = ["seed-1"]
        self.liked: list[str] = []
        self.candidates: list[LocalCandidate] = [
            LocalCandidate(media_id=10, public_id="rec-1", artist_key="a", playlist_co=3),
            LocalCandidate(media_id=11, public_id="rec-2", artist_key="b", session_co=2),
        ]
        self.fallback: list[LocalCandidate] = [
            LocalCandidate(media_id=20, public_id="popular-1", artist_key="c", play_count=9),
        ]
        self.in_library: dict[int, str] = {}
        self.missing_audio: set[str] = set()

        async def recently_played(session: object, user_id: int, limit: int) -> Result[list[str]]:
            return ok_result(list(self.recent))

        async def liked(
            session: object, user_id: int, limit: int | None = None
        ) -> Result[list[str]]:
            return ok_result(list(self.liked[:limit]))

        async def medias(
            session: object, public_ids: list[str], media_type_keys: list[int] | None
        ) -> Result[list[MediaModel]]:
            return ok_result(
                [
                    MediaModel(public_id=pid, id=1000 + i, provider_id=1)
                    for i, pid in enumerate(public_ids)
                ]
            )

        async def resolve(
            session: object, public_ids: list[str]
        ) -> list[BaseSongWithAlbumResponse]:
            songs = [make_song(pid) for pid in public_ids]
            for song in songs:
                song.downloaded = song.publicId not in self.missing_audio
                song.imageUrl = f"https://covers.example/{song.publicId}.jpg"
            return songs

        async def candidates(session: object, **kwargs: object) -> Result[list[LocalCandidate]]:
            self.candidate_calls += 1
            return ok_result(list(self.candidates))

        async def fallback(session: object, **kwargs: object) -> Result[list[LocalCandidate]]:
            return ok_result(list(self.fallback))

        async def in_library(
            session: object, artists_and_tracks: object
        ) -> Result[dict[int, list[str]]]:
            return ok_result({idx: [pid] for idx, pid in self.in_library.items()})

        async def seed_track(session: object, public_id: str) -> SeedTrack | None:
            return SeedTrack(artist_name="Seed Artist", track_name="Seed Song")

        self.candidate_calls = 0
        patches = [
            mock.patch(f"{MODULE}.StatsAccess.get_recently_played_songs_async", recently_played),
            mock.patch(
                f"{MODULE}.UserLikedMediaAccess.get_user_liked_media_public_ids_async",
                liked,
            ),
            mock.patch(f"{MODULE}.Media.get_medias_from_public_ids_async", medias),
            mock.patch(f"{MODULE}.Media.resolve_songs_from_public_ids_async", resolve),
            mock.patch(f"{MODULE}.RecommendationAccess.get_local_candidates_async", candidates),
            mock.patch(f"{MODULE}.RecommendationAccess.get_fallback_candidates_async", fallback),
            mock.patch(
                f"{MODULE}.RecommendationAccess.get_discover_song_candidates_async",
                in_library,
            ),
            mock.patch.object(Recommendation, "_resolve_seed_track_async", seed_track),
        ]
        for patcher in patches:
            patcher.start()
            self.addCleanup(patcher.stop)

        cache_patcher = mock.patch(CACHE_ACCESS)
        cache = cache_patcher.start()
        self.addCleanup(cache_patcher.stop)
        cache.get_cached_async = mock.AsyncMock(
            return_value=Result(code=ResultCode.NOT_FOUND, message="miss")
        )
        cache.set_cached_async = mock.AsyncMock(return_value=ok_result(True))

    def use_providers(self, *providers: FakeProvider) -> None:
        patcher = mock.patch.object(
            Recommendation,
            "external",
            ExternalRecommendations(providers=list(providers), timeout_seconds=0.05),
        )
        patcher.start()
        self.addCleanup(patcher.stop)

    async def for_you(self, limit: int = 5) -> RecommendationResult:
        a_result = await Recommendation.get_recommendations_for_user_async(
            session=mock.MagicMock(), user_id=1, limit=limit
        )
        self.assertTrue(a_result.is_ok(), a_result.message())
        return a_result.result()

    async def test_personalized_results_come_first_then_fallback(self) -> None:
        self.use_providers()
        result = await self.for_you(limit=5)
        self.assertEqual([s.publicId for s in result.songs], ["rec-1", "rec-2", "popular-1"])
        self.assertEqual(result.discover_status, EExternalStatus.DISABLED)

    async def test_new_user_without_history_gets_fallback(self) -> None:
        self.use_providers()
        self.recent = []
        self.candidates = []
        result = await self.for_you()
        self.assertEqual([s.publicId for s in result.songs], ["popular-1"])

    async def test_empty_library_returns_empty_lists(self) -> None:
        self.use_providers()
        self.recent = []
        self.candidates = []
        self.fallback = []
        result = await self.for_you()
        self.assertEqual(result.songs, [])
        self.assertEqual(result.discover, [])

    async def test_already_played_songs_are_never_recommended(self) -> None:
        self.use_providers()
        self.recent = ["seed-1", "rec-1"]
        result = await self.for_you()
        self.assertNotIn("rec-1", [s.publicId for s in result.songs])
        self.assertNotIn("seed-1", [s.publicId for s in result.songs])

    async def test_local_results_are_cached_briefly(self) -> None:
        self.use_providers()
        await self.for_you()
        await self.for_you()
        self.assertEqual(self.candidate_calls, 1)

    async def test_profile_uses_one_history_query_and_one_batched_id_lookup(self) -> None:
        self.recent = ["seed-1", "rec-1"]
        self.liked = ["liked-1"]
        recent = mock.AsyncMock(return_value=ok_result(self.recent))
        medias = mock.AsyncMock(
            return_value=ok_result(
                [
                    MediaModel(public_id=pid, id=i, provider_id=1)
                    for i, pid in enumerate([*self.recent, *self.liked], start=1)
                ]
            )
        )
        candidates = mock.AsyncMock(return_value=ok_result(self.candidates))
        with (
            mock.patch(f"{MODULE}.StatsAccess.get_recently_played_songs_async", recent),
            mock.patch(f"{MODULE}.Media.get_medias_from_public_ids_async", medias),
            mock.patch(f"{MODULE}.RecommendationAccess.get_local_candidates_async", candidates),
        ):
            result = await Recommendation.get_recommendations_for_user_async(
                session=mock.MagicMock(), user_id=1, include_external=False
            )
        self.assertTrue(result.is_ok())
        recent.assert_awaited_once()
        medias.assert_awaited_once()
        call = candidates.await_args
        assert call is not None
        self.assertEqual(call.kwargs["seed_media_ids"], [1, 2, 3])
        self.assertEqual(call.kwargs["exclude_media_ids"], [1, 2])

    async def test_cached_local_request_skips_profile_but_refreshes_exclusions(self) -> None:
        await Recommendation.get_recommendations_for_user_async(
            session=mock.MagicMock(), user_id=1, include_external=False
        )
        self.recent = ["rec-1"]
        with (
            mock.patch(f"{MODULE}.Media.get_medias_from_public_ids_async") as medias,
            mock.patch(
                f"{MODULE}.UserLikedMediaAccess.get_user_liked_media_public_ids_async"
            ) as liked,
            mock.patch.object(Recommendation, "_resolve_seed_track_async") as seed,
        ):
            result = await Recommendation.get_recommendations_for_user_async(
                session=mock.MagicMock(), user_id=1, include_external=False
            )
        self.assertTrue(result.is_ok())
        self.assertNotIn("rec-1", [s.publicId for s in result.result().songs])
        self.assertEqual(self.candidate_calls, 1)
        medias.assert_not_called()
        liked.assert_not_called()
        seed.assert_not_called()

    async def test_only_five_most_recent_songs_are_excluded(self) -> None:
        self.use_providers()
        self.recent = [f"recent-{i}" for i in range(5)] + ["popular-1"]
        result = await self.for_you()
        self.assertIn("popular-1", [s.publicId for s in result.songs])

    async def test_cached_discovery_without_history_still_uses_liked_seed(self) -> None:
        self.use_providers(FakeProvider("primary", ok(("New Artist", "New Song"))))
        self.recent = []
        self.liked = ["liked-1"]
        await self.for_you()
        with mock.patch.object(
            Recommendation, "_resolve_seed_track_async", mock.AsyncMock(return_value=None)
        ) as seed:
            await self.for_you()
        seed.assert_awaited_once_with(session=mock.ANY, public_id="liked-1")

    async def test_external_failures_keep_local_results(self) -> None:
        local_only = ["rec-1", "rec-2", "popular-1"]
        for name, provider in {
            "http error": FakeProvider("primary", failure()),
            "rate limited": FakeProvider("primary", failure(ResultCode.RATE_LIMITED)),
            "raises": FakeProvider("primary", raises=True),
            "timeout": FakeProvider("primary", ok(("X", "Late")), delay=5),
            "empty": FakeProvider("primary", ok()),
        }.items():
            with self.subTest(failure=name):
                recommendation_module._local_result_cache.clear()  # pyright: ignore[reportPrivateUsage]
                self.use_providers(provider)
                result = await self.for_you()
                self.assertEqual([s.publicId for s in result.songs], local_only)
                self.assertEqual(result.discover, [])
                self.assertIn(
                    result.discover_status,
                    {EExternalStatus.UNAVAILABLE, EExternalStatus.EMPTY},
                )

    async def test_home_mixes_use_distinct_seeds_and_keep_weekly_seed_during_the_week(self) -> None:
        self.recent = ["recent-one", "recent-two"]
        self.liked = ["liked-one", "liked-two"]
        self.use_providers()
        resolve = mock.AsyncMock(return_value=SeedTrack(artist_name="Artist", track_name="Track"))

        async def seed_for(mix: str, day: int) -> str:
            with mock.patch(f"{MODULE}.datetime") as clock:
                clock.now.return_value = datetime(2026, 12, day, tzinfo=UTC)
                if mix == "daily":
                    await Recommendation.get_recommendations_for_user_async(
                        session=mock.MagicMock(), user_id=1, mix="daily"
                    )
                else:
                    await Recommendation.get_recommendations_for_user_async(
                        session=mock.MagicMock(), user_id=1, mix="weekly"
                    )
            return resolve.call_args.kwargs["public_id"]

        with mock.patch.object(Recommendation, "_resolve_seed_track_async", resolve):
            weekly = await seed_for("weekly", 14)
            daily = await seed_for("daily", 14)
            self.assertNotEqual(daily, weekly)
            self.assertNotEqual(daily, await seed_for("daily", 15))
            self.assertEqual(weekly, await seed_for("weekly", 15))
            self.assertNotEqual(weekly, await seed_for("weekly", 21))

    async def test_lastfm_enabled_without_any_user_settings(self) -> None:
        provider = FakeProvider("lastfm", ok(("New Artist", "New Song")))
        self.use_providers(provider)
        result = await self.for_you()
        self.assertEqual(result.discover_status, EExternalStatus.OK)
        self.assertEqual(provider.calls, 1)
        self.assertEqual(result.discover[0].name, "New Song")

    async def test_missing_server_key_keeps_local_recommendations(self) -> None:
        provider = FakeProvider("lastfm", configured=False)
        self.use_providers(provider)
        result = await self.for_you()
        self.assertEqual(result.discover_status, EExternalStatus.DISABLED)
        self.assertEqual(provider.calls, 0)
        self.assertGreater(len(result.songs), 0)

    async def test_external_suggestions_are_actionable_and_deduplicated(self) -> None:
        self.use_providers(
            FakeProvider(
                "primary",
                ok(
                    ("Seed Artist", "Seed Song"),  # the seed itself: dropped
                    ("New Artist", "New Song"),  # not here yet: downloadable
                    ("Known", "Known Song"),  # in library, not played: playable
                    ("Played", "Played Song"),  # in library but played: dropped
                ),
            )
        )
        # Library matches use the SQL's 1-based ordinality over the ranked
        # suggestions (seed already removed): 2 -> Known, 3 -> Played.
        self.in_library = {2: "known-id", 3: "seed-1"}

        result = await self.for_you()

        self.assertEqual(result.discover_status, EExternalStatus.OK)
        self.assertEqual(result.discover_provider, "Primary")
        self.assertEqual(
            [(d.name, d.publicId, d.downloaded) for d in result.discover],
            [("New Song", None, False), ("Known Song", "known-id", True)],
        )
        for item in result.discover:
            # Never invent URLs: the download flow uses artist + track name.
            self.assertEqual(item.providerUrl, "")
            self.assertIsNone(item.url)
            self.assertTrue(item.artists[0].name)
        self.assertEqual(len(result.songs), 3)

    async def test_discovery_uses_provider_download_state(self) -> None:
        self.use_providers(FakeProvider("external", ok(("Artist", "Song"))))
        self.in_library = {1: "metadata-only"}
        self.missing_audio = {"metadata-only"}
        result = await self.for_you()
        self.assertEqual(result.discover[0].publicId, None)
        self.assertFalse(result.discover[0].downloaded)
        self.assertEqual(result.discover[0].imageUrl, "https://covers.example/metadata-only.jpg")

    async def test_discovery_can_reuse_a_downloaded_alternative(self) -> None:
        self.use_providers(FakeProvider("external", ok(("Artist", "Song"))))
        self.missing_audio = {"metadata-only"}
        with mock.patch(
            f"{MODULE}.RecommendationAccess.get_discover_song_candidates_async",
            mock.AsyncMock(return_value=ok_result({1: ["metadata-only", "playable-version"]})),
        ):
            result = await self.for_you()
        self.assertEqual(result.discover[0].publicId, "playable-version")
        self.assertTrue(result.discover[0].downloaded)
        self.assertEqual(result.discover[0].imageUrl, "https://covers.example/playable-version.jpg")

    def test_discovery_preserves_external_artwork_and_prefers_resolved_artwork(self) -> None:
        suggestion = ExternalSuggestion(
            artist_name="Artist", track_name="Song", image_url="https://covers.example/external.jpg"
        )
        external = Recommendation.build_discover_item(
            suggestion=suggestion, provider_name="External", public_id=None
        )
        self.assertEqual(external.imageUrl, suggestion.image_url)
        local = Recommendation.build_discover_item(
            suggestion=suggestion,
            provider_name="External",
            public_id="known",
            image_url="https://covers.example/local.jpg",
        )
        self.assertEqual(local.imageUrl, "https://covers.example/local.jpg")

    async def test_artwork_delegates_to_configured_capability_only(self) -> None:
        provider = FakeProvider("external", ok())
        self.use_providers(provider)
        with mock.patch.object(
            provider,
            "get_artwork_async",
            mock.AsyncMock(return_value=ok_result("https://covers.example/album.jpg")),
        ) as lookup:
            result = await Recommendation.get_artwork_async(
                provider_name="External", artist="Artist", track="Song"
            )
            self.assertTrue(result.is_ok())
            self.assertEqual(result.result(), "https://covers.example/album.jpg")
            lookup.assert_awaited_once_with(artist_name="Artist", track_name="Song")
            unsupported = await Recommendation.get_artwork_async(
                provider_name="Unknown", artist="Artist", track="Song"
            )
            self.assertTrue(unsupported.is_ok())
            self.assertEqual(unsupported.result(), "")
            provider._configured = False  # pyright: ignore[reportPrivateUsage]
            disabled = await Recommendation.get_artwork_async(
                provider_name="External", artist="Artist", track="Song"
            )
            self.assertTrue(disabled.is_ok())
            self.assertEqual(disabled.result(), "")
            lookup.assert_awaited_once()

    async def test_response_contract(self) -> None:
        self.use_providers(FakeProvider("primary", ok(("New Artist", "New Song"))))
        result = await self.for_you()
        response = Recommendation.to_song_list_response(result=result)
        self.assertIsInstance(response, SongListResponse)
        dumped = response.model_dump()
        self.assertEqual(dumped["discoverStatus"], "ok")
        self.assertEqual(dumped["discoverProvider"], "Primary")
        # Discover items keep the shape the existing download flow consumes.
        BaseSearchResultsItem.model_validate(dumped["discover"][0])

    async def test_legacy_clients_still_parse_the_response(self) -> None:
        # Older clients only know songs/discover; the new fields default.
        response = SongListResponse(songs=[make_song("a")])
        self.assertEqual(response.discoverStatus, "disabled")
        self.assertIsNone(response.discoverProvider)

    async def test_limit_is_bounded(self) -> None:
        self.assertEqual(Recommendation.clamp_limit(0), 1)
        self.assertEqual(Recommendation.clamp_limit(10_000), 50)

    async def test_reading_recommendations_never_starts_downloads(self) -> None:
        self.use_providers()
        with mock.patch(
            "core.framework.downloader.downloader.Downloader.download_multiple_medias_async"
        ) as download:
            await self.for_you()
            download.assert_not_called()

    async def test_local_only_request_does_not_wait_for_external_provider(self) -> None:
        provider = FakeProvider("slow")
        self.use_providers(provider)
        with (
            mock.patch.object(Recommendation.external, "get_suggestions_async") as external,
            mock.patch.object(Recommendation, "_resolve_seed_track_async") as seed,
        ):
            result = await Recommendation.get_recommendations_for_user_async(
                session=mock.MagicMock(), user_id=1, include_external=False
            )
            self.assertTrue(result.is_ok())
            self.assertGreater(len(result.result().songs), 0)
            external.assert_not_called()
            seed.assert_not_called()


if __name__ == "__main__":
    unittest.main()
