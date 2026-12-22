from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import pytest
from sqlalchemy import insert, text
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.user_media_listen_interval import UserMediaListenIntervalRow
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.framework.friend.listeningComparison import ListeningComparison

pytestmark = pytest.mark.integration


async def test_comparison_uses_exact_utc_windows_and_combines_people(
    database: AsyncSession,
) -> None:
    start = datetime(2026, 12, 11, tzinfo=UTC)
    end = start + timedelta(days=7)
    await database.execute(text("SET TIME ZONE 'America/New_York'"))
    await database.execute(
        insert(CoreMediaRow),
        {
            "id": 41,
            "public_id": "compare-song",
            "provider_id": 1,
            "media_type_key": MediaTypeEnum.SONG.value,
        },
    )
    await database.execute(
        insert(UserMediaListenIntervalRow),
        [
            {
                "user_id": 1,
                "media_id": 41,
                "date_added": start + timedelta(hours=5),
                "time_ms_start": 0,
                "time_ms_end": 120_000,
            },
            {
                "user_id": 1,
                "media_id": 41,
                "date_added": start + timedelta(hours=6),
                "time_ms_start": 0,
                "time_ms_end": 420_000,
            },
            {
                "user_id": 2,
                "media_id": 41,
                "date_added": start + timedelta(hours=17),
                "time_ms_start": 0,
                "time_ms_end": 540_000,
            },
            {
                "user_id": 2,
                "media_id": 41,
                "date_added": start - timedelta(days=1),
                "time_ms_start": 0,
                "time_ms_end": 60_000,
            },
            {
                "user_id": 2,
                "media_id": 41,
                "date_added": end,
                "time_ms_start": 0,
                "time_ms_end": 60_000,
            },
        ],
    )
    with patch("core.framework.friend.listeningComparison.parse_range", return_value=(start, end)):
        response = await ListeningComparison.get_async(
            session=database, user_id=1, friend_id=2, period="7d"
        )
    assert response.is_ok(), response.info()
    data = response.result()
    assert len(data.points) == 28
    assert [(p.myMinutes, p.friendMinutes) for p in data.points[:4]] == [
        (2, 0),
        (7, 0),
        (0, 9),
        (0, 0),
    ]
    assert data.points[1].start == start + timedelta(hours=6)
    assert (data.mine.minutes, data.friend.minutes) == (9, 9)
    assert data.friend.longestStreak == 1
