"""One-time copy of YouTube Music media into the core tables.

Core then holds the editable version and youtube_music keeps the original source data.
Every statement only adds missing rows, so existing core edits are never replaced.
"""

from core.models.databaseMigration import Migration

MIGRATIONS = (
    Migration(
        version=16,
        name="copy_youtube_music_media_into_core",
        statements=(
            """
            INSERT INTO core.artist (id, name, image_id)
            SELECT a.id, a.name, a.image_id FROM youtube_music.artist a
            ON CONFLICT (id) DO NOTHING
            """,
            """
            INSERT INTO core.album (id, name, release_date, image_id)
            SELECT a.id, a.title, a.release_date, a.image_id FROM youtube_music.album a
            ON CONFLICT (id) DO NOTHING
            """,
            """
            INSERT INTO core.album_artist (album_id, artist_id, position)
            SELECT aa.album_id, aa.artist_id,
                   ROW_NUMBER() OVER (PARTITION BY aa.album_id ORDER BY aa.artist_id) - 1
            FROM youtube_music.album_artists aa
            ON CONFLICT DO NOTHING
            """,
            """
            INSERT INTO core.song (
                id, name, album_id, duration_ms, real_duration_ms,
                disc_number, track_number, image_id, storage_object_id, isrc
            )
            SELECT t.id, t.title, t.album_id, t.duration_ms, NULL,
                   t.disc_number, t.track_number, t.image_id, t.storage_object_id,
                   t.isrc
            FROM youtube_music.track t
            ON CONFLICT (id) DO NOTHING
            """,
            """
            INSERT INTO core.song_artist (song_id, artist_id, position)
            SELECT ta.track_id, ta.artist_id,
                   ROW_NUMBER() OVER (PARTITION BY ta.track_id ORDER BY ta.artist_id) - 1
            FROM youtube_music.track_artists ta
            ON CONFLICT DO NOTHING
            """,
            """
            INSERT INTO core.playlist (id, name, description, image_id, owner_name, is_public)
            SELECT p.id, p.name, p.description, p.image_id, p.owner, TRUE
            FROM youtube_music.playlist p
            ON CONFLICT (id) DO NOTHING
            """,
            """
            INSERT INTO core.playlist_media (playlist_id, media_id, position, added_at, disabled)
            SELECT pt.playlist_id, pt.song_id, pt.position, pt.added_at, pt.disabled
            FROM youtube_music.playlist_track pt
            WHERE NOT EXISTS (
                SELECT 1 FROM core.playlist_media cpm WHERE cpm.playlist_id = pt.playlist_id
            )
            """,
            """
            UPDATE core.media m
            SET provider_url = 'https://music.youtube.com/channel/' || a.youtube_id
            FROM youtube_music.artist a WHERE m.id = a.id AND m.provider_url = ''
            """,
            """
            UPDATE core.media m
            SET provider_url = 'https://music.youtube.com/browse/' || a.youtube_id
            FROM youtube_music.album a WHERE m.id = a.id AND m.provider_url = ''
            """,
            """
            UPDATE core.media m
            SET provider_url = 'https://music.youtube.com/watch?v=' || t.youtube_id
            FROM youtube_music.track t WHERE m.id = t.id AND m.provider_url = ''
            """,
            """
            UPDATE core.media m
            SET provider_url = 'https://music.youtube.com/playlist?list=' || p.youtube_id
            FROM youtube_music.playlist p WHERE m.id = p.id AND m.provider_url = ''
            """,
        ),
    ),
    Migration(
        version=21,
        name="youtube_music_unknown_album_ids_to_null",
        # Albums known only by name from a track used to get a made-up id, "album-<title>".
        # Adding the real album then created a second row. Store NULL instead, so the
        # album can be found and given its real id later.
        statements=(
            "ALTER TABLE youtube_music.album ALTER COLUMN youtube_id DROP NOT NULL",
            """
            UPDATE core.media m SET provider_url = ''
            FROM youtube_music.album a
            WHERE m.id = a.id AND a.youtube_id LIKE 'album-%'
            """,
            "UPDATE youtube_music.album SET youtube_id = NULL WHERE youtube_id LIKE 'album-%'",
        ),
    ),
    Migration(
        version=22,
        name="youtube_music_unknown_artist_ids_to_null",
        # Same as version 21, for artists known only by name: "artist-<name>".
        statements=(
            "ALTER TABLE youtube_music.artist ALTER COLUMN youtube_id DROP NOT NULL",
            """
            UPDATE core.media m SET provider_url = ''
            FROM youtube_music.artist a
            WHERE m.id = a.id AND a.youtube_id LIKE 'artist-%'
            """,
            "UPDATE youtube_music.artist SET youtube_id = NULL WHERE youtube_id LIKE 'artist-%'",
        ),
    ),
)
