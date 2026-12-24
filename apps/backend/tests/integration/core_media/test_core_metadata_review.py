"""Accepted reviews change core only; the provider keeps the source data."""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.coreArtistAccess import CoreArtistAccess
from core.access.coreMetadataReviewAccess import CoreMetadataReviewAccess
from core.access.coreSongAccess import CoreSongAccess
from core.access.coreVideoAccess import CoreVideoAccess
from core.access.db.ormModels.album import CoreAlbumRow
from core.access.db.ormModels.artist import CoreArtistRow
from core.access.db.ormModels.song_artist import CoreSongArtistRow
from core.access.db.ormModels.video_artist import CoreVideoArtistRow


async def test_review_renames_recredits_and_reuses_existing_artists(
    database: AsyncSession,
) -> None:
    band = (
        await CoreArtistAccess.create_artist_async(
            session=database, provider_id=1, provider_url="", name="The Band", image_id=None
        )
    ).result()
    uploader = (
        await CoreArtistAccess.create_artist_async(
            session=database, provider_id=2, provider_url="", name="Uploader", image_id=None
        )
    ).result()
    video = (
        await CoreVideoAccess.create_video_async(
            session=database,
            provider_id=2,
            provider_url="",
            name="LIVE GOOD QUALITY 4K",
            duration_ms=1000,
            aspect_ratio=16 / 9,
            image_id=None,
            artist_ids=[uploader.id],
        )
    ).result()

    applied = await CoreMetadataReviewAccess.apply_async(
        session=database,
        media_id=video.id,
        changes={"title": "Live at the Arena", "artist": ["The Band", "New Guest"]},
    )
    assert applied.is_ok(), applied.info()
    await database.refresh(video)
    assert video.name == "Live at the Arena"
    credits = (
        await database.execute(
            select(CoreArtistRow.id, CoreArtistRow.name)
            .join(CoreVideoArtistRow, CoreVideoArtistRow.artist_id == CoreArtistRow.id)
            .where(CoreVideoArtistRow.video_id == video.id)
            .order_by(CoreVideoArtistRow.position)
        )
    ).all()
    # The existing artist from another provider is reused; the unknown one is created.
    assert [name for _, name in credits] == ["The Band", "New Guest"]
    assert credits[0][0] == band.id


async def test_review_moves_a_song_to_a_new_album_and_rejects_foreign_fields(
    database: AsyncSession,
) -> None:
    artist = (
        await CoreArtistAccess.create_artist_async(
            session=database, provider_id=2, provider_url="", name="Solo", image_id=None
        )
    ).result()
    song = (
        await CoreSongAccess.create_song_async(
            session=database,
            provider_id=2,
            provider_url="",
            name="Single",
            album_id=None,
            duration_ms=1000,
            disc_number=1,
            track_number=1,
            image_id=1,
            artist_ids=[artist.id],
        )
    ).result()
    rejected = await CoreMetadataReviewAccess.apply_async(
        session=database, media_id=song.id, changes={"releaseDate": "2026-01-01"}
    )
    assert rejected.is_not_ok()

    applied = await CoreMetadataReviewAccess.apply_async(
        session=database, media_id=song.id, changes={"album": "Collected"}
    )
    assert applied.is_ok(), applied.info()
    await database.refresh(song)
    album = await database.get(CoreAlbumRow, song.album_id)
    assert album is not None and album.name == "Collected" and album.image_id == 1
    song_credit = (
        await database.execute(
            select(CoreSongArtistRow.artist_id).where(CoreSongArtistRow.song_id == song.id)
        )
    ).scalar_one()
    assert song_credit == artist.id
