"""Song and video responses show what core holds, including edits made in core."""

from unittest.mock import AsyncMock

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.coreAlbumAccess import CoreAlbumAccess
from core.access.coreArtistAccess import CoreArtistAccess
from core.access.coreSongAccess import CoreSongAccess
from core.access.coreVideoAccess import CoreVideoAccess
from core.framework.media.coreMedia import CoreMedia
from core.framework.media.image import Image
from result import Result, ResultCode


async def test_responses_follow_core_edits_and_keep_request_order(
    database: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        Image,
        "get_internal_image_urls_async",
        AsyncMock(return_value=Result(code=ResultCode.OK, message="OK", result={1: "/cover"})),
    )
    uploader = (
        await CoreArtistAccess.create_artist_async(
            session=database,
            provider_id=2,
            provider_url="https://channel",
            name="Random Uploader",
            image_id=1,
        )
    ).result()
    band = (
        await CoreArtistAccess.create_artist_async(
            session=database, provider_id=2, provider_url="", name="The Band", image_id=None
        )
    ).result()
    album = (
        await CoreAlbumAccess.create_album_async(
            session=database,
            provider_id=2,
            provider_url="https://album",
            name="Live",
            release_date="2026",
            image_id=1,
            artist_ids=[band.id],
        )
    ).result()
    song = (
        await CoreSongAccess.create_song_async(
            session=database,
            provider_id=2,
            provider_url="https://song",
            name="Opener",
            album_id=album.id,
            duration_ms=1000,
            disc_number=1,
            track_number=1,
            image_id=None,
            artist_ids=[band.id],
            storage_object_id=1,
        )
    ).result()
    video = (
        await CoreVideoAccess.create_video_async(
            session=database,
            provider_id=2,
            provider_url="https://video",
            name="LIVE concert GOOD QUALITY FULL HD 4K",
            duration_ms=1000,
            aspect_ratio=16 / 9,
            image_id=1,
            artist_ids=[uploader.id],
        )
    ).result()
    # Correct the video in core: real title, real artist.
    video.name = "Live at the Arena"
    await CoreVideoAccess.set_video_artists_async(
        session=database, video_id=video.id, artist_ids=[band.id]
    )
    await database.flush()

    from sqlalchemy import select

    from core.access.db.ormModels.media import CoreMediaRow

    song_public_id, video_public_id = (
        await database.execute(
            select(CoreMediaRow.public_id)
            .where(CoreMediaRow.id.in_([song.id, video.id]))
            .order_by(CoreMediaRow.id)
        )
    ).scalars()

    songs = await CoreMedia.get_songs_async(
        session=database, public_ids=["missing", song_public_id]
    )
    assert songs.is_ok(), songs.info()
    [song_response] = songs.result()
    assert song_response.name == "Opener"
    assert [a.name for a in song_response.artists] == ["The Band"]
    assert song_response.album.name == "Live"
    assert song_response.album.providerUrl == "https://album"
    assert song_response.imageUrl == "/cover"  # the album's image
    assert song_response.downloaded

    videos = await CoreMedia.get_videos_async(session=database, public_ids=[video_public_id])
    assert videos.is_ok(), videos.info()
    [video_response] = videos.result()
    assert video_response.name == "Live at the Arena"
    assert [a.name for a in video_response.artists] == ["The Band"]
    assert not video_response.downloaded
