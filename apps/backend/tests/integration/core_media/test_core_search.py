"""Search reads core, so an edited name is found and the source title is not."""

from unittest.mock import AsyncMock

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.adminSearchAccess import AdminSearchAccess
from core.access.coreArtistAccess import CoreArtistAccess
from core.access.coreStationAccess import CoreStationAccess
from core.access.coreVideoAccess import CoreVideoAccess
from core.framework.media.image import Image


async def test_search_finds_the_edited_core_name(
    database: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(Image, "get_internal_image_urls_by_ids_async", AsyncMock(return_value={}))
    channel = await CoreArtistAccess.create_artist_async(
        session=database, provider_id=2, provider_url="", name="Random Uploader", image_id=1
    )
    video = await CoreVideoAccess.create_video_async(
        session=database,
        provider_id=2,
        provider_url="",
        name="LIVE concert GOOD QUALITY FULL HD 4K",
        duration_ms=1000,
        aspect_ratio=16 / 9,
        image_id=1,
        artist_ids=[channel.result().id],
    )
    station = await CoreStationAccess.create_station_async(
        session=database,
        provider_id=2,
        provider_url="",
        name="Night Radio",
        stream_url="https://stream",
        image_url=None,
        homepage=None,
        bitrate=None,
        country=None,
        country_code=None,
        codec=None,
        tags=["jazz"],
        geo_lat=None,
        geo_long=None,
    )
    assert video.is_ok() and station.is_ok()
    video.result().name = "Live at the Arena"
    await database.flush()

    found = await AdminSearchAccess.search_media_index_async(
        session=database, query="Live at the Arena", limit=5
    )
    assert found.is_ok(), found.info()
    assert found.result()[0].internal_id == video.result().id
    assert found.result()[0].subtitle == "Random Uploader"

    stations = await AdminSearchAccess.search_media_index_async(
        session=database, query="Night Radio", limit=5
    )
    assert stations.is_ok(), stations.info()
    assert stations.result()[0].internal_id == station.result().id
