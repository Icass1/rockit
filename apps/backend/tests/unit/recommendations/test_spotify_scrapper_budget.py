import asyncio
from unittest.mock import patch

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

import tests  # noqa: F401  # pyright: ignore[reportUnusedImport]  (test env setup)
from result import ResultCode
from spotifyScrapper.framework.spotifyScrapperApi import SPOTIFY_MAX_OPERATIONS, SpotifyScrapperApi

PLAYLIST_ID = "37i9dQZEVXbNFJfN1Vw8d9"


@pytest.mark.parametrize("start_with_search", [False, True])
async def test_real_sdk_does_not_retry_429_and_blocks_other_operations(
    start_with_search: bool,
) -> None:
    requests: list[httpx.Request] = []

    def handle(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(429, headers={"Retry-After": "120"})

    api = SpotifyScrapperApi()
    async with httpx.AsyncClient(transport=httpx.MockTransport(handle)) as client:
        with patch("spotify_scraper.http.transport.httpx.AsyncClient", return_value=client):
            try:
                async with AsyncSession() as session:
                    if start_with_search:
                        search = await api.search_async(query="test")
                        playlist = await api.get_playlist_async(session=session, id=PLAYLIST_ID)
                    else:
                        playlist = await api.get_playlist_async(session=session, id=PLAYLIST_ID)
                        search = await api.search_async(query="test")
            finally:
                await api.aclose()

    assert search.code() == ResultCode.RATE_LIMITED
    assert playlist.code() == ResultCode.RATE_LIMITED
    assert len(requests) == 1


async def test_spotify_rejects_excess_operations_without_queueing() -> None:
    release = asyncio.Event()
    admitted = asyncio.Event()
    started = 0

    async def hold_request(*_args: object, **_kwargs: object) -> None:
        nonlocal started
        started += 1
        if started == SPOTIFY_MAX_OPERATIONS:
            admitted.set()
        await release.wait()
        raise asyncio.CancelledError

    api = SpotifyScrapperApi()
    with patch("spotify_scraper.AsyncSpotifyClient.search", side_effect=hold_request):
        requests = [
            asyncio.create_task(api.search_async(query=str(index)))
            for index in range(SPOTIFY_MAX_OPERATIONS)
        ]
        try:
            await asyncio.wait_for(admitted.wait(), timeout=1.0)
            overflow = await api.search_async(query="overflow")
            assert overflow.code() == ResultCode.RATE_LIMITED
        finally:
            release.set()
            await asyncio.gather(*requests, return_exceptions=True)
            await api.aclose()
    assert started == SPOTIFY_MAX_OPERATIONS


@pytest.mark.parametrize(
    "url,expected",
    [
        ("https://p.scdn.co/mp3-preview/abc123?cid=test", True),
        ("https://p.scdn.co.example.org/mp3-preview/abc123", False),
        (None, False),
    ],
)
async def test_hover_preview_caches_available_and_missing_audio(
    url: str | None, expected: bool
) -> None:
    from types import SimpleNamespace

    api = SpotifyScrapperApi()
    with patch(
        "spotify_scraper.AsyncSpotifyClient.get_track",
        return_value=SimpleNamespace(preview_url=url),
    ) as fetch:
        try:
            for _ in range(2):
                response = await api.preview_async(spotify_id=PLAYLIST_ID)
                assert response.is_ok()
                assert response.result().previewUrl == (url if expected else None)
            fetch.assert_awaited_once_with(PLAYLIST_ID)
        finally:
            await api.aclose()
