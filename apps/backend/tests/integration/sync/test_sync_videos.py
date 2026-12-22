"""Changes to a synced video against real PostgreSQL: its file, duration and credits."""

from datetime import UTC, datetime
from typing import Any

from sqlalchemy import insert, update
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.coreArtistAccess import CoreArtistAccess
from core.access.coreVideoAccess import CoreVideoAccess
from core.access.db.shared_metadata import shared_metadata
from core.access.syncAccess import SyncAccess
from core.framework.sync.features.media.mediaRows import ARTISTS_TABLE, MEDIA_TABLE
from core.framework.sync.features.media.mediaSource import MediaSyncSource
from core.framework.sync.syncSource import SyncContext
from core.responses.sync.syncServerMessages import SyncRowOp

HOLDER_ID = 1
OTHER_ID = 2


async def _artist(session: AsyncSession, name: str) -> int:
    created = await CoreArtistAccess.create_artist_async(
        session=session, provider_id=2, provider_url=f"https://{name}", name=name, image_id=None
    )
    assert created.is_ok(), created.info()
    return created.result().id


async def _video(session: AsyncSession, artist_id: int) -> int:
    """A video without a file or duration, in HOLDER_ID's library."""
    created = await CoreVideoAccess.create_video_async(
        session=session,
        provider_id=2,
        provider_url="https://video",
        name="Live",
        duration_ms=None,
        image_id=None,
        artist_ids=[artist_id],
    )
    assert created.is_ok(), created.info()
    video_id = created.result().id
    await session.execute(
        insert(shared_metadata.tables["core.user_library_media"]),
        dict(user_id=HOLDER_ID, media_id=video_id, date_added=datetime(2026, 1, 1, tzinfo=UTC)),
    )
    await session.commit()
    return video_id


async def _max_seq(session: AsyncSession) -> int:
    bounds = await SyncAccess.log_bounds_async(session=session)
    assert bounds.is_ok(), bounds.info()
    return bounds.result()[1]


async def _ops(session: AsyncSession, user_id: int, after: int) -> list[SyncRowOp]:
    changes = await SyncAccess.changes_since_async(session=session, after_seq=after, limit=1000)
    assert changes.is_ok(), changes.info()
    ops = await MediaSyncSource().changes_async(
        session=session, context=SyncContext(user_id=user_id), changes=changes.result()
    )
    assert ops.is_ok(), ops.info()
    return ops.result()


def _media(ops: list[SyncRowOp]) -> dict[str, Any]:
    [op] = [op for op in ops if op.table == MEDIA_TABLE]
    assert op.value is not None
    return op.value["media"]


async def test_a_downloaded_video_reaches_clients_with_its_duration(synced: AsyncSession) -> None:
    video_id = await _video(synced, await _artist(synced, "band"))
    start = await _max_seq(synced)

    filed = await CoreVideoAccess.set_video_file_async(
        session=synced, video_id=video_id, storage_object_id=1
    )
    assert filed.is_ok(), filed.info()
    measured = await CoreVideoAccess.set_video_real_duration_async(
        session=synced, video_id=video_id, real_duration_ms=61_500
    )
    assert measured.is_ok(), measured.info()
    await synced.commit()

    media = _media(await _ops(synced, HOLDER_ID, after=start))
    assert media["downloaded"] is True
    assert media["duration_ms"] == 61_500
    assert await _ops(synced, OTHER_ID, after=start) == []


async def test_video_credits_and_artist_edits_reach_clients(synced: AsyncSession) -> None:
    uploader, band = await _artist(synced, "uploader"), await _artist(synced, "band")
    video_id = await _video(synced, uploader)
    before = await _max_seq(synced)

    credited = await CoreVideoAccess.set_video_artists_async(
        session=synced, video_id=video_id, artist_ids=[band]
    )
    assert credited.is_ok(), credited.info()
    await synced.commit()
    ops = await _ops(synced, HOLDER_ID, after=before)
    [artist] = [op for op in ops if op.table == ARTISTS_TABLE]
    assert _media(ops)["artistPublicIds"] == [artist.key]

    before = await _max_seq(synced)
    artists = shared_metadata.tables["core.artist"]
    await synced.execute(update(artists).where(artists.c.id == band).values(name="Renamed"))
    await synced.commit()
    ops = await _ops(synced, HOLDER_ID, after=before)
    [renamed] = [op for op in ops if op.table == ARTISTS_TABLE]
    assert renamed.key == artist.key
    assert renamed.value is not None and "Renamed" in str(renamed.value)
