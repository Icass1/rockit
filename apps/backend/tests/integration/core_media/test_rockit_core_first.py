"""Uploads are created in core first; rockit keeps the original upload record."""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.artist import CoreArtistRow
from core.access.db.ormModels.song import CoreSongRow
from core.access.db.ormModels.song_artist import CoreSongArtistRow
from rockit.access.db.ormModels.artist import RockitArtistRow
from rockit.access.rockitAccess import RockitAccess


async def test_uploaded_song_and_album_are_created_in_core(database: AsyncSession) -> None:
    song = await RockitAccess.create_song_async(
        session=database,
        name="Upload",
        artist_names=["Second", "First", "Second"],
        provider_id=2,
        image_id=1,
        duration_ms=1234,
        disc_number=1,
        track_number=4,
        storage_object_id=1,
    )
    assert song.is_ok(), song.info()
    album = await RockitAccess.create_album_async(
        session=database,
        name="Record",
        artist_names=["First"],
        provider_id=2,
        image_id=1,
        release_date="2026",
    )
    assert album.is_ok(), album.info()
    placed = await RockitAccess.add_song_to_album_async(
        session=database,
        album_id=album.result().id,
        song_id=song.result().id,
        disc_number=2,
        track_number=7,
    )
    assert placed.is_ok(), placed.info()

    core_song = await database.get(CoreSongRow, song.result().id, populate_existing=True)
    assert core_song is not None
    assert core_song.name == "Upload"
    assert core_song.storage_object_id == 1
    assert (core_song.album_id, core_song.disc_number, core_song.track_number) == (
        album.result().id,
        2,
        7,
    )

    artists = {row.name: row for row in await database.scalars(select(RockitArtistRow))}
    assert set(artists) == {"First", "Second"}
    ordered = await database.scalars(
        select(CoreArtistRow.name)
        .join(CoreSongArtistRow, CoreSongArtistRow.artist_id == CoreArtistRow.id)
        .where(CoreSongArtistRow.song_id == song.result().id)
        .order_by(CoreSongArtistRow.position)
    )
    assert list(ordered) == ["Second", "First"]

    # Core edits stay in core; the upload record keeps what was uploaded.
    core_song.name = "Corrected"
    await database.flush()
    assert song.result().name == "Upload"
