"""One-time copy of uploaded Rockit media into the core tables.

Rockit artists were not core media before, so they get a core media identity first and
rockit.artist.media_id records it. Every statement only adds missing rows.
"""

from core.models.databaseMigration import Migration

# The registered module of this provider, with or without the bootstrap package prefix.
_ROCKIT_PROVIDER = """
    SELECT p.id FROM core.provider p
    WHERE split_part(regexp_replace(p.module, '^(apps\\.)?backend\\.', ''), '.', 1) = 'rockit'
    ORDER BY p.id LIMIT 1
"""

MIGRATIONS = (
    Migration(
        version=18,
        name="copy_rockit_media_into_core",
        statements=(
            "ALTER TABLE rockit.artist ADD COLUMN IF NOT EXISTS media_id INTEGER",
            # One statement creates the identities and records them, so the foreign key
            # (checked at the end of the statement) always finds the new core media rows.
            f"""
            WITH pending AS (
                SELECT a.id AS artist_id,
                       nextval(pg_get_serial_sequence('core.media', 'id')) AS media_id
                FROM rockit.artist a
                WHERE a.media_id IS NULL
            ),
            created AS (
                INSERT INTO core.media (id, public_id, provider_id, media_type_key)
                SELECT p.media_id,
                       substr(md5(random()::text || clock_timestamp()::text || p.artist_id::text),
                              1, 32),
                       ({_ROCKIT_PROVIDER}),
                       1
                FROM pending p
                RETURNING id
            )
            UPDATE rockit.artist a SET media_id = p.media_id
            FROM pending p
            WHERE a.id = p.artist_id
            """,
            """
            DO $$
            BEGIN
                IF NOT EXISTS (
                    SELECT 1 FROM pg_constraint
                    WHERE conrelid = 'rockit.artist'::regclass
                        AND confrelid = 'core.media'::regclass
                        AND contype = 'f'
                ) THEN
                    ALTER TABLE rockit.artist ADD CONSTRAINT artist_media_id_fkey
                        FOREIGN KEY (media_id) REFERENCES core.media (id);
                END IF;
            END $$
            """,
            """
            INSERT INTO core.artist (id, name, image_id)
            SELECT a.media_id, a.name, a.image_id FROM rockit.artist a
            ON CONFLICT (id) DO NOTHING
            """,
            """
            INSERT INTO core.album (id, name, release_date, image_id)
            SELECT a.id, a.name, a.release_date, a.image_id FROM rockit.album a
            ON CONFLICT (id) DO NOTHING
            """,
            """
            INSERT INTO core.album_artist (album_id, artist_id, position)
            SELECT aa.album_id, a.media_id,
                   ROW_NUMBER() OVER (PARTITION BY aa.album_id ORDER BY a.id) - 1
            FROM rockit.album_artists aa JOIN rockit.artist a ON a.id = aa.artist_id
            ON CONFLICT DO NOTHING
            """,
            """
            INSERT INTO core.song (
                id, name, album_id, duration_ms, real_duration_ms,
                disc_number, track_number, image_id, storage_object_id
            )
            SELECT s.id, s.name, s.album_id, s.duration_ms, NULL,
                   s.disc_number, s.track_number, s.image_id, s.storage_object_id
            FROM rockit.song s
            ON CONFLICT (id) DO NOTHING
            """,
            """
            INSERT INTO core.song_artist (song_id, artist_id, position)
            SELECT sa.song_id, a.media_id,
                   ROW_NUMBER() OVER (PARTITION BY sa.song_id ORDER BY a.id) - 1
            FROM rockit.song_artists sa JOIN rockit.artist a ON a.id = sa.artist_id
            ON CONFLICT DO NOTHING
            """,
            # Required since version 28, and already there when create_all made the table.
            "ALTER TABLE core.video ADD COLUMN IF NOT EXISTS aspect_ratio DOUBLE PRECISION",
            """
            INSERT INTO core.video (
                id, name, duration_ms, real_duration_ms, image_id, storage_object_id,
                aspect_ratio
            )
            SELECT v.id, v.name, v.duration_ms, NULL, v.image_id, v.storage_object_id,
                   16.0 / 9
            FROM rockit.video v
            ON CONFLICT (id) DO NOTHING
            """,
            """
            INSERT INTO core.video_artist (video_id, artist_id, position)
            SELECT va.video_id, a.media_id,
                   ROW_NUMBER() OVER (PARTITION BY va.video_id ORDER BY a.id) - 1
            FROM rockit.video_artists va JOIN rockit.artist a ON a.id = va.artist_id
            ON CONFLICT DO NOTHING
            """,
        ),
    ),
)
