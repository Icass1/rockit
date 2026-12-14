"""Collection membership and credits come from core tables only."""

from datetime import UTC, datetime

from sqlalchemy import insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.collectionCatalog import collection_catalog
from core.access.coreAlbumAccess import CoreAlbumAccess
from core.access.coreArtistAccess import CoreArtistAccess
from core.access.corePlaylistAccess import CorePlaylistAccess, NewCorePlaylistEntry
from core.access.coreSongAccess import CoreSongAccess
from core.access.db.ormModels.song import CoreSongRow
from core.access.db.shared_metadata import shared_metadata


async def test_album_order_playlist_entries_and_personal_disables(
    database: AsyncSession,
) -> None:
    guest = (
        await CoreArtistAccess.create_artist_async(
            session=database, provider_id=2, provider_url="", name="Guest", image_id=None
        )
    ).result()
    main = (
        await CoreArtistAccess.create_artist_async(
            session=database, provider_id=2, provider_url="", name="Main", image_id=None
        )
    ).result()
    album = (
        await CoreAlbumAccess.create_album_async(
            session=database,
            provider_id=2,
            provider_url="https://album",
            name="Album",
            release_date="2026",
            image_id=None,
            artist_ids=[main.id, guest.id],
        )
    ).result()
    songs: list[CoreSongRow] = []
    for disc, track in ((2, 1), (1, 2), (1, 1)):
        song = await CoreSongAccess.create_song_async(
            session=database,
            provider_id=2,
            provider_url="",
            name=f"Song {disc}-{track}",
            album_id=album.id,
            duration_ms=1000,
            disc_number=disc,
            track_number=track,
            image_id=None,
            artist_ids=[main.id],
        )
        songs.append(song.result())
    playlist = (
        await CorePlaylistAccess.create_playlist_async(
            session=database,
            provider_id=2,
            provider_url="",
            name="Imported",
            description=None,
            image_id=None,
            owner_id=None,
            owner_name="Someone",
            is_public=True,
        )
    ).result()
    now = datetime.now(UTC)
    appended = await CorePlaylistAccess.append_playlist_media_async(
        session=database,
        playlist_id=playlist.id,
        entries=[NewCorePlaylistEntry(media_id=s.id, added_at=now) for s in songs[:2]],
    )
    assert appended.is_ok(), appended.info()
    members = shared_metadata.tables["core.playlist_media"]
    first_entry = (
        await database.execute(
            select(members.c.id).where(
                members.c.playlist_id == playlist.id, members.c.media_id == songs[0].id
            )
        )
    ).scalar_one()
    await database.execute(
        insert(shared_metadata.tables["core.playlist_media_disabled"]),
        dict(playlist_media_id=first_entry, user_id=1),
    )

    edges = collection_catalog.edges(user_id=1)
    album_songs = (
        await database.execute(
            select(edges.c.media_id).where(edges.c.parent_id == album.id).order_by(edges.c.position)
        )
    ).scalars()
    assert list(album_songs) == [songs[2].id, songs[1].id, songs[0].id]
    for user_id, expected in ((1, [songs[1].id]), (2, [songs[0].id, songs[1].id])):
        user_edges = collection_catalog.edges(user_id=user_id)
        entries = (
            await database.execute(
                select(user_edges.c.media_id)
                .where(user_edges.c.parent_id == playlist.id)
                .order_by(user_edges.c.position)
            )
        ).scalars()
        assert list(entries) == expected

    artists = collection_catalog.artists()
    credits = (
        await database.execute(
            select(artists.c.name)
            .where(artists.c.parent_id == album.id)
            .order_by(artists.c.position)
        )
    ).scalars()
    assert list(credits) == ["Main", "Guest"]
