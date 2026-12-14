"""Video stats credit the artists core holds for each video, in credit order."""

from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import create_engine
from sqlalchemy.engine import CursorResult
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import Executable

from core.access.statsAccess import StatsAccess
from core.access.statsV2Access import StatsV2Access
from core.framework.media.image import Image

pytestmark = pytest.mark.unit


@pytest.fixture
def catalog(monkeypatch: pytest.MonkeyPatch) -> Iterator[AsyncMock]:
    monkeypatch.setattr(
        Image, "get_internal_image_urls_by_ids_async", AsyncMock(return_value={100: "/cover"})
    )
    engine = create_engine("sqlite://")
    with engine.connect() as connection:
        connection.exec_driver_sql("ATTACH DATABASE ':memory:' AS core")
        statements = [
            "CREATE TABLE core.media (id INTEGER PRIMARY KEY, public_id TEXT)",
            "CREATE TABLE core.image (id INTEGER PRIMARY KEY)",
            "CREATE TABLE core.artist (id INTEGER PRIMARY KEY, name TEXT, image_id INTEGER)",
            "CREATE TABLE core.album (id INTEGER PRIMARY KEY, name TEXT, image_id INTEGER)",
            "CREATE TABLE core.song (id INTEGER PRIMARY KEY, name TEXT, album_id INTEGER, "
            "image_id INTEGER, duration_ms INTEGER, real_duration_ms INTEGER)",
            "CREATE TABLE core.song_artist (song_id INTEGER, artist_id INTEGER, position INTEGER)",
            "CREATE TABLE core.video (id INTEGER PRIMARY KEY, name TEXT, image_id INTEGER, "
            "duration_ms INTEGER, real_duration_ms INTEGER)",
            "CREATE TABLE core.video_artist (video_id INTEGER, artist_id INTEGER, "
            "position INTEGER)",
            "CREATE TABLE core.user_media_listened "
            "(user_id INTEGER, media_id INTEGER, date_added TEXT)",
            "CREATE TABLE core.user_media_listen_interval (user_id INTEGER, media_id INTEGER, "
            "date_added TEXT, time_ms_start INTEGER, time_ms_end INTEGER)",
            "INSERT INTO core.media VALUES (1, 'video-one'), (2, 'video-two'), "
            "(10, 'channel-one'), (20, 'channel-two')",
            "INSERT INTO core.image VALUES (100), (200), (300)",
            # Core holds the corrected credit, whatever channel uploaded the video.
            "INSERT INTO core.artist VALUES (10, 'Actual Artist', 200), (20, 'Second Artist', 300)",
            "INSERT INTO core.video VALUES (1, 'First concert', 100, 30000, NULL), "
            "(2, 'Second concert', 100, 30000, NULL)",
            "INSERT INTO core.video_artist VALUES (1, 20, 1), (1, 10, 0), (2, 20, 0)",
            "INSERT INTO core.user_media_listened VALUES "
            "(42, 1, '2026-11-10 12:00:00'), (42, 1, '2026-11-10 13:00:00'), "
            "(42, 2, '2026-11-10 14:00:00')",
            "INSERT INTO core.user_media_listen_interval VALUES "
            "(42, 1, '2026-11-10 12:00:00', 0, 2000), "
            "(42, 1, '2026-11-10 13:00:00', 5000, 8000), "
            "(42, 2, '2026-11-10 14:00:00', 0, 1000)",
        ]
        for statement in statements:
            connection.exec_driver_sql(statement)

        async def execute(statement: Executable, params: dict[str, Any]) -> CursorResult[Any]:
            bindings = {
                key: value.isoformat(sep=" ") if isinstance(value, datetime) else value
                for key, value in params.items()
            }
            return connection.execute(statement, bindings)

        session = AsyncMock(spec=AsyncSession)
        session.execute.side_effect = execute
        yield session
    engine.dispose()


@pytest.mark.parametrize("access", [StatsAccess, StatsV2Access])
async def test_video_rankings_credit_every_core_artist_in_order(
    catalog: AsyncMock, access: type[StatsAccess] | type[StatsV2Access]
) -> None:
    result = await access.get_top_videos_async(
        session=catalog,
        user_id=42,
        start_date=datetime(2026, 11, 1, tzinfo=UTC),
        end_date=datetime(2026, 12, 1, tzinfo=UTC),
        limit=10,
    )
    assert result.is_ok(), result.info()
    videos = result.result()
    assert [(video.publicId, video.subtitle) for video in videos] == [
        ("video-one", "Actual Artist, Second Artist"),
        ("video-two", "Second Artist"),
    ]
    assert [video.value for video in videos] == ([2, 1] if access is StatsAccess else [5000, 1000])
    catalog.execute.assert_awaited_once()
