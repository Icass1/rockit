"""Stored files and export tags are read from, and cleared in, core."""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.coreAlbumAccess import CoreAlbumAccess
from core.access.coreArtistAccess import CoreArtistAccess
from core.access.coreSongAccess import CoreSongAccess
from core.access.db.ormModels.song import CoreSongRow
from core.access.db.ormModels.storageObject import StorageObjectRow
from core.access.mediaFiles import MediaFiles


async def test_files_tags_and_clearing_use_core(database: AsyncSession) -> None:
    key = (await database.execute(select(StorageObjectRow.key).limit(1))).scalar_one()
    storage_id = (await database.execute(select(StorageObjectRow.id).limit(1))).scalar_one()
    second = (
        await CoreArtistAccess.create_artist_async(
            session=database, provider_id=2, provider_url="", name="Zed", image_id=None
        )
    ).result()
    first = (
        await CoreArtistAccess.create_artist_async(
            session=database, provider_id=2, provider_url="", name="Amy", image_id=None
        )
    ).result()
    album = (
        await CoreAlbumAccess.create_album_async(
            session=database,
            provider_id=2,
            provider_url="",
            name="Record",
            release_date="2026-01-01",
            image_id=1,
            artist_ids=[second.id],
        )
    ).result()
    song = (
        await CoreSongAccess.create_song_async(
            session=database,
            provider_id=2,
            provider_url="",
            name="Track",
            album_id=album.id,
            duration_ms=1000,
            disc_number=1,
            track_number=3,
            image_id=None,
            artist_ids=[second.id, first.id],
            storage_object_id=storage_id,
            isrc="USAAA2600001",
        )
    ).result()

    files = MediaFiles.files()
    rows = (await database.execute(select(files).where(files.c.id == song.id))).all()
    assert [tuple(row) for row in rows] == [(song.id, key, "Track")]

    tags = (await database.execute(MediaFiles.audio_tags([song.id]))).mappings().one()
    assert tags["artists"] == ["Zed", "Amy"]
    assert tags["album_artists"] == ["Zed"]
    assert (tags["album"], tags["date"], tags["track"], tags["disc"]) == (
        "Record",
        "2026-01-01",
        3,
        1,
    )
    assert (tags["isrc"], tags["image_id"]) == ("USAAA2600001", 1)

    cleared = await MediaFiles.clear_files_async(session=database, media_ids=[song.id])
    assert cleared.is_ok() and cleared.result() == [key]
    await database.refresh(song)
    assert isinstance(song, CoreSongRow) and song.storage_object_id is None
