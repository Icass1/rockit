"""The one-time provider migrations seed core and never replace core edits."""

from datetime import UTC, datetime
from typing import Any

import pytest
from sqlalchemy import insert, text
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.migrations import MIGRATIONS as ALL_MIGRATIONS
from core.access.db.shared_metadata import shared_metadata
from core.models.databaseMigration import Migration
from default.access.db.migrations import MIGRATIONS as DEFAULT_MIGRATIONS
from radioBrowser.access.db.migrations import MIGRATIONS as RADIO_MIGRATIONS
from rockit.access.db.migrations import MIGRATIONS as ROCKIT_MIGRATIONS
from spotify.access.db.migrations import MIGRATIONS as SPOTIFY_MIGRATIONS
from youtube.access.db.migrations import MIGRATIONS as YOUTUBE_MIGRATIONS

NOW = datetime(2026, 12, 1, tzinfo=UTC)


async def add(session: AsyncSession, table: str, rows: list[dict[str, Any]]) -> None:
    await session.execute(insert(shared_metadata.tables[table]), rows)


async def media(session: AsyncSession, media_id: int, provider_id: int, media_type: int) -> None:
    await add(
        session,
        "core.media",
        [
            dict(
                id=media_id,
                public_id=f"media-{media_id}",
                provider_id=provider_id,
                media_type_key=media_type,
            )
        ],
    )


async def run(session: AsyncSession, migrations: tuple[Migration, ...]) -> None:
    for migration in migrations:
        for statement in migration.statements:
            await session.execute(text(statement))


async def scalar(session: AsyncSession, sql: str) -> object:
    return await session.scalar(text(sql))


async def create_old_default_tables(session: AsyncSession) -> None:
    """Create the default playlist tables that databases from before core playlists have."""
    for statement in (
        "CREATE SCHEMA IF NOT EXISTS default_schema",
        "CREATE TABLE default_schema.playlist (id INTEGER PRIMARY KEY, name VARCHAR, "
        "description VARCHAR, image_id INTEGER, is_public BOOLEAN, owner_id INTEGER)",
        "CREATE TABLE default_schema.playlist_media (id INTEGER PRIMARY KEY, "
        "playlist_id INTEGER, position INTEGER, media_id INTEGER, date_added TIMESTAMPTZ)",
        "CREATE TABLE default_schema.playlist_contributor (playlist_id INTEGER, "
        "user_id INTEGER, role_key INTEGER)",
        "CREATE TABLE default_schema.user_disabled_playlist_media (user_id INTEGER, "
        "playlist_media_id INTEGER)",
        "CREATE TABLE default_schema.user_playlist_media_expanded (user_id INTEGER, "
        "playlist_id INTEGER, playlist_media_id INTEGER, is_expanded BOOLEAN)",
    ):
        await session.execute(text(statement))


async def seed_spotify(session: AsyncSession) -> None:
    await add(session, "core.provider", [dict(id=3, name="Spotify", module="spotify.p.s")])
    for media_id, kind in [(10, 1), (11, 2), (12, 4), (13, 3)]:
        await media(session, media_id=media_id, provider_id=3, media_type=kind)
    await add(
        session,
        "spotify.artist",
        [dict(id=10, spotify_id="ar", name="Artist", followers=0, popularity=0, image_id=1)],
    )
    await add(session, "spotify.genre", [dict(id=1, name="jazz")])
    await add(session, "spotify.artist_genre", [dict(artist_id=10, genre_id=1)])
    await add(
        session,
        "spotify.album",
        [
            dict(
                id=11,
                spotify_id="al",
                name="Album",
                release_date="2026",
                popularity=0,
                disc_count=1,
                image_id=1,
            )
        ],
    )
    await add(session, "spotify.album_artist", [dict(album_id=11, artist_id=10)])
    await add(
        session,
        "spotify.track",
        [
            dict(
                id=12,
                spotify_id="tr",
                name="Song",
                duration_ms=1000,
                track_number=2,
                disc_number=1,
                album_id=11,
                isrc="X",
                storage_object_id=1,
            )
        ],
    )
    await add(session, "spotify.track_artist", [dict(track_id=12, artist_id=10)])
    await add(
        session,
        "spotify.playlist",
        [dict(id=13, spotify_id="pl", name="List", owner="Someone", followers=0)],
    )
    await add(
        session,
        "spotify.playlist_track",
        [dict(playlist_id=13, song_id=12, added_at=NOW, disabled=False)],
    )


async def test_spotify_copy_seeds_core_once_and_keeps_core_edits(database: AsyncSession) -> None:
    await seed_spotify(session=database)
    await run(session=database, migrations=SPOTIFY_MIGRATIONS)

    assert await scalar(database, "SELECT name FROM core.song WHERE id=12") == "Song"
    assert await scalar(database, "SELECT album_id FROM core.song WHERE id=12") == 11
    assert await scalar(database, "SELECT storage_object_id FROM core.song WHERE id=12") == 1
    assert await scalar(database, "SELECT artist_id FROM core.song_artist WHERE song_id=12") == 10
    assert await scalar(database, "SELECT artist_id FROM core.album_artist WHERE album_id=11") == 10
    assert await scalar(database, "SELECT owner_name FROM core.playlist WHERE id=13") == "Someone"
    assert await scalar(database, "SELECT media_id FROM core.playlist_media") == 12
    assert (
        await scalar(
            database,
            "SELECT g.name FROM core.artist_genre ag JOIN core.genre g ON g.id = ag.genre_id",
        )
        == "jazz"
    )
    assert (
        await scalar(database, "SELECT provider_url FROM core.media WHERE id=12")
        == "https://open.spotify.com/track/tr"
    )

    # Core edits survive a second run, and nothing is duplicated.
    await database.execute(text("UPDATE core.song SET name='Corrected' WHERE id=12"))
    await run(session=database, migrations=SPOTIFY_MIGRATIONS)
    assert await scalar(database, "SELECT name FROM core.song WHERE id=12") == "Corrected"
    assert await scalar(database, "SELECT name FROM spotify.track WHERE id=12") == "Song"
    assert await scalar(database, "SELECT count(*) FROM core.playlist_media") == 1
    assert await scalar(database, "SELECT count(*) FROM core.song_artist") == 1


async def test_youtube_copy_credits_the_uploader_channel(database: AsyncSession) -> None:
    await add(database, "core.provider", [dict(id=3, name="YouTube", module="youtube.p.y")])
    await media(session=database, media_id=20, provider_id=3, media_type=1)
    await media(session=database, media_id=21, provider_id=3, media_type=5)
    await add(
        database,
        "youtube.channel",
        [dict(id=20, youtube_id="ch", name="Random uploader", image_id=1)],
    )
    await add(
        database,
        "youtube.video",
        [
            dict(
                id=21,
                youtube_id="v",
                name="Live 4K FULL HD",
                duration_ms=5000,
                view_count=0,
                like_count=0,
                comment_count=0,
                image_id=1,
                channel_id=20,
                youtube_url="https://www.youtube.com/watch?v=v",
            )
        ],
    )
    await run(session=database, migrations=YOUTUBE_MIGRATIONS)
    assert await scalar(database, "SELECT name FROM core.video WHERE id=21") == "Live 4K FULL HD"
    ratio = await scalar(database, "SELECT aspect_ratio FROM core.video WHERE id=21")
    assert ratio == pytest.approx(16 / 9)
    assert await scalar(database, "SELECT artist_id FROM core.video_artist") == 20
    assert await scalar(database, "SELECT name FROM core.artist WHERE id=20") == "Random uploader"
    assert (
        await scalar(database, "SELECT provider_url FROM core.media WHERE id=21")
        == "https://www.youtube.com/watch?v=v"
    )


async def test_rockit_artists_receive_a_core_identity(database: AsyncSession) -> None:
    await media(session=database, media_id=30, provider_id=2, media_type=4)
    await add(database, "rockit.artist", [dict(id=1, name="Local artist", image_id=1)])
    await add(
        database,
        "rockit.song",
        [
            dict(
                id=30,
                name="Uploaded",
                duration_ms=1000,
                storage_object_id=1,
                image_id=1,
                disc_number=1,
                track_number=1,
            )
        ],
    )
    await add(database, "rockit.song_artists", [dict(song_id=30, artist_id=1)])
    await run(session=database, migrations=ROCKIT_MIGRATIONS)
    artist_media_id = await scalar(database, "SELECT media_id FROM rockit.artist WHERE id=1")
    assert artist_media_id is not None
    assert (
        await scalar(database, f"SELECT media_type_key FROM core.media WHERE id={artist_media_id}")
        == 1
    )
    assert (
        await scalar(database, f"SELECT name FROM core.artist WHERE id={artist_media_id}")
        == "Local artist"
    )
    assert await scalar(database, "SELECT artist_id FROM core.song_artist") == artist_media_id
    await run(session=database, migrations=ROCKIT_MIGRATIONS)
    assert await scalar(database, "SELECT count(*) FROM core.artist") == 1


async def test_default_copy_is_skipped_without_old_tables(database: AsyncSession) -> None:
    await run(session=database, migrations=DEFAULT_MIGRATIONS)
    assert await scalar(database, "SELECT count(*) FROM core.playlist") == 0


async def test_radio_and_default_playlists_are_copied(database: AsyncSession) -> None:
    await add(database, "core.provider", [dict(id=3, name="Radio", module="radioBrowser.p.r")])
    await media(session=database, media_id=40, provider_id=3, media_type=6)
    await add(database, "radio_browser.country", [dict(id=1, name="Spain", country_code="ES")])
    await add(database, "radio_browser.codec", [dict(id=1, name="MP3")])
    await add(database, "radio_browser.tag", [dict(id=1, tag="rock"), dict(id=2, tag="pop")])
    await add(
        database,
        "radio_browser.station",
        [
            dict(
                id=40,
                radio_id="r",
                name="Station",
                stream_url="https://stream",
                country_id=1,
                codec_id=1,
            )
        ],
    )
    await add(
        database,
        "radio_browser.station_tag",
        [dict(station_id=40, tag_id=1), dict(station_id=40, tag_id=2)],
    )
    await run(session=database, migrations=RADIO_MIGRATIONS)
    assert await scalar(database, "SELECT tags FROM core.station") == "pop,rock"
    assert await scalar(database, "SELECT country_code FROM core.station") == "ES"

    await media(session=database, media_id=50, provider_id=1, media_type=3)
    await create_old_default_tables(database)
    for statement in (
        "INSERT INTO default_schema.playlist VALUES (50, 'Mine', NULL, 1, FALSE, 1)",
        "INSERT INTO default_schema.playlist_media VALUES (7, 50, 0, 40, now())",
        "INSERT INTO default_schema.user_disabled_playlist_media VALUES (2, 7)",
    ):
        await database.execute(text(statement))
    await run(session=database, migrations=DEFAULT_MIGRATIONS)
    assert await scalar(database, "SELECT owner_id FROM core.playlist WHERE id=50") == 1
    assert await scalar(database, "SELECT id FROM core.playlist_media WHERE playlist_id=50") == 7
    assert await scalar(database, "SELECT user_id FROM core.playlist_media_disabled") == 2
    # New entries continue after the copied IDs.
    next_id = await scalar(
        database,
        "INSERT INTO core.playlist_media (playlist_id, media_id, position, added_at, disabled) "
        "VALUES (50, 40, 1, now(), FALSE) RETURNING id",
    )
    assert next_id == 8


async def test_default_entries_keep_their_ids_next_to_provider_playlists(
    database: AsyncSession,
) -> None:
    """Rockit entry IDs start at 1, like the IDs provider copies take from the sequence."""
    await seed_spotify(database)
    await media(session=database, media_id=50, provider_id=1, media_type=3)
    await create_old_default_tables(database)
    for statement in (
        "INSERT INTO default_schema.playlist VALUES (50, 'Mine', NULL, 1, FALSE, 1)",
        "INSERT INTO default_schema.playlist_media VALUES "
        "(1, 50, 0, 12, now()), (2, 50, 1, 12, now())",
        "INSERT INTO default_schema.user_disabled_playlist_media VALUES (2, 2)",
        "INSERT INTO default_schema.user_playlist_media_expanded VALUES (1, 50, 1, TRUE)",
    ):
        await database.execute(text(statement))

    # Every one-time copy, in the order startup applies them.
    await run(session=database, migrations=tuple(m for m in ALL_MIGRATIONS if m.version >= 13))

    entries = (
        await database.execute(
            text("SELECT id, playlist_id, position FROM core.playlist_media ORDER BY id")
        )
    ).all()
    assert [tuple(row) for row in entries[:2]] == [(1, 50, 0), (2, 50, 1)]
    assert [row.playlist_id for row in entries[2:]] == [13]
    assert entries[2].id > 2
    assert (
        await scalar(
            database,
            "SELECT pm.playlist_id FROM core.playlist_media_disabled d "
            "JOIN core.playlist_media pm ON pm.id = d.playlist_media_id WHERE d.user_id = 2",
        )
        == 50
    )
    assert (
        await scalar(
            database,
            "SELECT pm.playlist_id FROM core.playlist_media_expanded e "
            "JOIN core.playlist_media pm ON pm.id = e.playlist_media_id WHERE e.user_id = 1",
        )
        == 50
    )
