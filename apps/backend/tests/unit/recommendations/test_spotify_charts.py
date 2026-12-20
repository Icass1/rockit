from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock, patch

from sqlalchemy.ext.asyncio import AsyncSession

from result import Result, ResultCode
from spotifyScrapper.framework.models.spotifyScrapperApi import (
    ScrappedArtist,
    ScrappedPlaylist,
    ScrappedPlaylistItem,
    ScrappedTrack,
)
from spotifyScrapper.framework.spotifyCharts import CHARTS, SpotifyCharts


def playlist_with_tracks(count: int, total: int | None = None) -> ScrappedPlaylist:
    return ScrappedPlaylist(
        id=CHARTS[0].playlist_id,
        name="Top 50",
        total_tracks=total,
        tracks=[
            ScrappedPlaylistItem(
                track=ScrappedTrack(
                    id=f"{index:022}",
                    name=f"Track {index}",
                    artists=[ScrappedArtist(id="artist", name="Artist")],
                )
            )
            for index in range(count)
        ],
    )


def test_chart_preserves_the_source_order_and_rejects_an_incomplete_result() -> None:
    chart = CHARTS[0]
    assert SpotifyCharts.build_snapshot(chart=chart, playlist=playlist_with_tracks(count=30)) == []
    tracks = SpotifyCharts.build_snapshot(chart=chart, playlist=playlist_with_tracks(count=55))
    assert [track.name for track in tracks] == [f"Track {index}" for index in range(50)]
    assert tracks[-1].providerUrl == f"https://open.spotify.com/track/{49:022}"
    assert not any(track.downloaded for track in tracks)


def test_editorial_refresh_rolls_over_on_friday() -> None:
    now = datetime(2026, 12, 19, 13, tzinfo=UTC)
    assert CHARTS[0].next_refresh(now=now) == now + timedelta(days=1)
    assert CHARTS[-1].next_refresh(now=now) == datetime(2026, 12, 25, 10, tzinfo=UTC)


async def test_refresh_releases_database_before_spotify_and_preserves_old_snapshot() -> None:
    session_open = False

    @asynccontextmanager
    async def session_scope() -> AsyncGenerator[AsyncSession, None]:
        nonlocal session_open
        async with AsyncSession() as session:
            session_open = True
            try:
                yield session
            finally:
                session_open = False

    async def incomplete(playlist_id: str, limit: int) -> Result[ScrappedPlaylist]:
        assert not session_open
        assert limit == 50 and playlist_id == CHARTS[0].playlist_id
        return Result(
            code=ResultCode.OK, message="OK", result=playlist_with_tracks(count=30, total=50)
        )

    module = "spotifyScrapper.framework.spotifyCharts"
    with (
        patch(f"{module}.db_context.session_scope_async", new=session_scope),
        patch(
            f"{module}.SpotifyChartAccess.claim_async",
            AsyncMock(return_value=Result(code=ResultCode.OK, message="OK", result=True)),
        ),
        patch(
            f"{module}.spotify_scrapper_api.get_chart_playlist_async", side_effect=incomplete
        ) as fetch,
        patch(f"{module}.SpotifyChartAccess.save_async", AsyncMock()) as save,
    ):
        await SpotifyCharts.refresh_async(chart=CHARTS[0])

    fetch.assert_awaited_once()
    save.assert_not_awaited()


async def test_chart_reads_never_call_spotify() -> None:
    module = "spotifyScrapper.framework.spotifyCharts"
    with (
        patch(f"{module}.SpotifyCharts.enabled", return_value=True),
        patch(
            f"{module}.SpotifyChartAccess.get_tracks_async",
            AsyncMock(return_value=Result(code=ResultCode.OK, message="OK", result=[])),
        ),
        patch(f"{module}.spotify_scrapper_api.get_chart_playlist_async", AsyncMock()) as fetch,
    ):
        async with AsyncSession() as session:
            result = await SpotifyCharts.get_async(session=session, key="spain")

    assert result.is_ok()
    assert result.result().tracks == []
    fetch.assert_not_awaited()
