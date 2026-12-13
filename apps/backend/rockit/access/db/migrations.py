"""One-time backfill of this provider's basic core media records."""

from core.models.databaseMigration import Migration

MIGRATIONS = (
    Migration(
        version=18,
        name="backfill_rockit_core_media",
        statements=(
            """
            LOCK TABLE rockit.album, rockit.album_artists, rockit.artist, rockit.song,
                       rockit.song_artists, rockit.video, rockit.video_artists IN SHARE ROW
                EXCLUSIVE MODE
            """,
            """
            INSERT INTO core.artist (source_key,
                                  media_id, name, image_id, provider_url)
            SELECT 'rockit.artist:' || s.id::text, NULL, s.name, s.image_id, ''
            FROM rockit.artist s
            WHERE TRUE ON CONFLICT (source_key) DO
                UPDATE
                SET media_id=EXCLUDED.media_id, name=EXCLUDED.name,
                image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.media_summary (id,
                                  name, image_id, provider_url)
            SELECT s.id, s.name, s.image_id, ''
            FROM rockit.album s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.media_summary (id,
                                  name, image_id, provider_url)
            SELECT s.id, s.name, s.image_id, ''
            FROM rockit.song s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.media_summary (id,
                                  name, image_id, provider_url)
            SELECT s.id, s.name, s.image_id, ''
            FROM rockit.video s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.collection_item (source_key,
                                  parent_id, media_id, POSITION, added_at, disabled)
            SELECT 'rockit.song:' || s.id::text, s.album_id, s.id,
                   s.disc_number::bigint * 1000000 + s.track_number, s.date_added, FALSE
            FROM rockit.song s
            WHERE s.album_id IS NOT NULL ON CONFLICT (source_key) DO
                UPDATE
                SET parent_id=EXCLUDED.parent_id, media_id=EXCLUDED.media_id,
                POSITION=EXCLUDED.position,
            added_at=EXCLUDED.added_at,
            disabled=EXCLUDED.disabled
            """,
            """
            INSERT INTO core.album (id, release_date)
            SELECT s.id, s.release_date
            FROM rockit.album s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET release_date=EXCLUDED.release_date
            """,
            """
            INSERT INTO core.song (id,
                                  album_id, duration_ms, disc_number, track_number,
                                  storage_object_id)
            SELECT s.id, s.album_id, s.duration_ms, s.disc_number, s.track_number,
                   s.storage_object_id
            FROM rockit.song s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET album_id=EXCLUDED.album_id, duration_ms=EXCLUDED.duration_ms,
                    disc_number=EXCLUDED.disc_number, track_number=EXCLUDED.track_number,
                    storage_object_id=EXCLUDED.storage_object_id
            """,
            """
            INSERT INTO core.video (id,
                                  duration_ms, storage_object_id)
            SELECT s.id, s.duration_ms, s.storage_object_id
            FROM rockit.video s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET duration_ms=EXCLUDED.duration_ms,
                storage_object_id=EXCLUDED.storage_object_id
            """,
            """
            INSERT INTO core.media_artist (media_id,
                                  artist_key)
            SELECT s.song_id, 'rockit.artist:' || s.artist_id::text
            FROM rockit.song_artists s
            WHERE TRUE ON CONFLICT (media_id, artist_key) DO NOTHING
            """,
            """
            INSERT INTO core.media_artist (media_id,
                                  artist_key)
            SELECT s.album_id, 'rockit.artist:' || s.artist_id::text
            FROM rockit.album_artists s
            WHERE TRUE ON CONFLICT (media_id, artist_key) DO NOTHING
            """,
            """
            INSERT INTO core.media_artist (media_id,
                                  artist_key)
            SELECT s.video_id, 'rockit.artist:' || s.artist_id::text
            FROM rockit.video_artists s
            WHERE TRUE ON CONFLICT (media_id, artist_key) DO NOTHING
            """,
        ),
    ),
)
