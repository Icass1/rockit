"""Core creates each media first; providers store their originals under the same id."""

from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.coreAlbumAccess import CoreAlbumAccess
from core.access.coreArtistAccess import CoreArtistAccess
from core.access.corePlaylistAccess import CorePlaylistAccess, NewCorePlaylistEntry
from core.access.coreSongAccess import CoreSongAccess
from core.access.db.ormModels.genre import CoreGenreRow
from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.song_artist import CoreSongArtistRow


async def test_song_is_created_in_core_with_ordered_artists(database: AsyncSession) -> None:
    first = await CoreArtistAccess.create_artist_async(
        session=database, provider_id=2, provider_url="", name="First", image_id=1
    )
    second = await CoreArtistAccess.create_artist_async(
        session=database, provider_id=2, provider_url="", name="Second", image_id=None
    )
    artist_ids = [second.result().id, first.result().id]
    album = await CoreAlbumAccess.create_album_async(
        session=database,
        provider_id=2,
        provider_url="",
        name="Album",
        release_date="2026",
        image_id=1,
        artist_ids=artist_ids,
    )
    song = await CoreSongAccess.create_song_async(
        session=database,
        provider_id=2,
        provider_url="https://example.test/song",
        name="Song",
        album_id=album.result().id,
        duration_ms=1000,
        disc_number=1,
        track_number=3,
        image_id=None,
        artist_ids=artist_ids,
        is_explicit=True,
        explicit_source="test",
    )
    assert song.is_ok()

    media = await database.get(CoreMediaRow, song.result().id)
    assert media is not None
    assert media.media_type_key == 4
    assert media.provider_url == "https://example.test/song"
    assert media.is_explicit is True
    ordered = await database.scalars(
        select(CoreSongArtistRow.artist_id)
        .where(CoreSongArtistRow.song_id == song.result().id)
        .order_by(CoreSongArtistRow.position)
    )
    assert list(ordered) == artist_ids

    file_result = await CoreSongAccess.set_song_file_async(
        session=database, song_id=song.result().id, storage_object_id=1
    )
    assert file_result.is_ok()
    await database.refresh(song.result())
    assert song.result().storage_object_id == 1


async def test_genres_are_shared_and_playlists_append_in_order(database: AsyncSession) -> None:
    artist = await CoreArtistAccess.create_artist_async(
        session=database, provider_id=2, provider_url="", name="Artist", image_id=None
    )
    for genres in (["rock", "pop"], ["rock", "jazz", ""]):
        result = await CoreArtistAccess.set_artist_genres_async(
            session=database, artist_id=artist.result().id, genre_names=genres
        )
        assert result.is_ok()
    names = await database.scalars(select(CoreGenreRow.name).order_by(CoreGenreRow.name))
    assert list(names) == ["jazz", "pop", "rock"]

    playlist = await CorePlaylistAccess.create_playlist_async(
        session=database,
        provider_id=1,
        provider_url="",
        name="Mine",
        description=None,
        image_id=None,
        owner_id=1,
        owner_name=None,
        is_public=False,
    )
    now = datetime(2026, 12, 1, tzinfo=UTC)
    await CorePlaylistAccess.append_playlist_media_async(
        session=database,
        playlist_id=playlist.result().id,
        entries=[NewCorePlaylistEntry(media_id=artist.result().id, added_at=now)],
    )
    entries = await CorePlaylistAccess.append_playlist_media_async(
        session=database,
        playlist_id=playlist.result().id,
        entries=[NewCorePlaylistEntry(media_id=artist.result().id, added_at=now)],
    )
    assert [entry.position for entry in entries.result()] == [1]
