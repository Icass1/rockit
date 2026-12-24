"""Every video has an aspect ratio from the moment it is created."""

import pytest
from sqlalchemy import insert, text
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.coreVideoAccess import CoreVideoAccess
from core.access.db.migrations import MIGRATIONS
from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.shared_metadata import shared_metadata
from core.framework.media.coreMedia import CoreMedia
from core.responses.baseVideoResponse import BaseVideoResponse
from rockit.access.rockitAccess import RockitAccess
from youtube.access.youtubeAccess import YouTubeAccess
from youtube.youtubeApiTypes.rawYoutubeApiVideo import RawYoutubeVideo


async def _response(session: AsyncSession, video_id: int) -> BaseVideoResponse:
    media = await session.get(CoreMediaRow, video_id)
    assert media is not None
    public_id = media.public_id
    session.expire_all()
    result = await CoreMedia.get_videos_async(session=session, public_ids=[public_id])
    return result.result()[0]


async def test_upload_keeps_its_ratio_and_the_command_can_correct_it(
    database: AsyncSession,
) -> None:
    created = await RockitAccess.create_video_async(
        session=database,
        name="Upload",
        artist_names=["Artist"],
        provider_id=2,
        image_id=1,
        duration_ms=1000,
        aspect_ratio=9 / 16,
        storage_object_id=1,
    )
    assert created.is_ok(), created.info()
    video_id = created.result().id
    assert (await _response(database, video_id)).aspectRatio == pytest.approx(9 / 16)

    files = (await CoreVideoAccess.get_video_files_async(session=database)).result()
    assert [(key, file.id if file else None) for key, file in files] == [(video_id, 1)]
    saved = await CoreVideoAccess.set_aspect_ratios_async(
        session=database, aspect_ratios={video_id: 4 / 3}
    )
    assert saved.is_ok(), saved.info()
    assert (await _response(database, video_id)).aspectRatio == pytest.approx(4 / 3)
    ratio = await CoreVideoAccess.get_aspect_ratio_async(session=database, video_id=video_id)
    assert ratio.result() == pytest.approx(4 / 3)


@pytest.mark.parametrize(
    ("player", "expected"),
    [({"embedWidth": "8192", "embedHeight": "8192"}, 1.0), (None, 16 / 9)],
)
async def test_youtube_video_is_inserted_with_its_ratio(
    database: AsyncSession, player: dict[str, str] | None, expected: float
) -> None:
    channel = CoreMediaRow(public_id="channel", provider_id=2, media_type_key=3)
    database.add(channel)
    await database.flush()
    await database.execute(
        insert(shared_metadata.tables["core.artist"]), dict(id=channel.id, name="C", image_id=1)
    )
    await database.execute(
        insert(shared_metadata.tables["youtube.channel"]),
        dict(id=channel.id, youtube_id="c", name="C", image_id=1),
    )
    created = await YouTubeAccess.get_or_create_video(
        database,
        raw=RawYoutubeVideo(id="v", snippet={"title": "V"}, player=player),
        channel_id=channel.id,
        provider_id=2,
        image_id=1,
    )
    assert created.is_ok(), created.info()
    response = await _response(database, created.result().id)
    assert response.aspectRatio == pytest.approx(expected)
    assert not response.downloaded


async def test_migration_fills_existing_videos_without_a_default(database: AsyncSession) -> None:
    created = await RockitAccess.create_video_async(
        session=database,
        name="Old",
        artist_names=["Artist"],
        provider_id=2,
        image_id=1,
        duration_ms=1000,
        aspect_ratio=1.0,
        storage_object_id=1,
    )
    assert created.is_ok(), created.info()
    await database.execute(text("ALTER TABLE core.video DROP COLUMN aspect_ratio"))
    migration = next(m for m in MIGRATIONS if m.name == "add_core_video_aspect_ratio")
    for statement in migration.statements:
        await database.execute(text(statement))
    assert await database.scalar(text("SELECT aspect_ratio FROM core.video")) == pytest.approx(
        16 / 9
    )
    column = await database.execute(
        text(
            "SELECT is_nullable, column_default FROM information_schema.columns "
            "WHERE table_schema='core' AND table_name='video' AND column_name='aspect_ratio'"
        )
    )
    assert tuple(column.one()) == ("NO", None)
