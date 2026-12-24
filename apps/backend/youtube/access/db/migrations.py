"""One-time copy of YouTube media into the core tables.

Core then holds the editable version and youtube keeps the original source data, such
as the uploader channel and the original video title. Every statement only adds missing
rows, so existing core edits are never replaced.
"""

from core.models.databaseMigration import Migration

MIGRATIONS = (
    Migration(
        version=17,
        name="copy_youtube_media_into_core",
        statements=(
            """
            INSERT INTO core.artist (id, name, image_id)
            SELECT c.id, c.name, c.image_id FROM youtube.channel c
            ON CONFLICT (id) DO NOTHING
            """,
            # Required since version 28, and already there when create_all made the table.
            "ALTER TABLE core.video ADD COLUMN IF NOT EXISTS aspect_ratio DOUBLE PRECISION",
            """
            INSERT INTO core.video (
                id, name, duration_ms, real_duration_ms, image_id, storage_object_id,
                aspect_ratio
            )
            SELECT v.id, v.name, v.duration_ms, v.real_duration_ms, v.image_id,
                   v.storage_object_id, 16.0 / 9
            FROM youtube.video v
            ON CONFLICT (id) DO NOTHING
            """,
            """
            INSERT INTO core.video_artist (video_id, artist_id, position)
            SELECT v.id, v.channel_id, 0 FROM youtube.video v
            ON CONFLICT DO NOTHING
            """,
            """
            INSERT INTO core.playlist (id, name, description, image_id, owner_name, is_public)
            SELECT p.id, p.name, p.description, p.image_id, p.owner, TRUE
            FROM youtube.playlist p
            ON CONFLICT (id) DO NOTHING
            """,
            """
            INSERT INTO core.playlist_media (playlist_id, media_id, position, added_at, disabled)
            SELECT pv.playlist_id, pv.video_id,
                   ROW_NUMBER() OVER (
                       PARTITION BY pv.playlist_id ORDER BY pv.added_at, pv.video_id
                   ) - 1,
                   pv.added_at, pv.disabled
            FROM youtube.playlist_video pv
            WHERE NOT EXISTS (
                SELECT 1 FROM core.playlist_media cpm WHERE cpm.playlist_id = pv.playlist_id
            )
            """,
            """
            UPDATE core.media m
            SET provider_url = 'https://www.youtube.com/channel/' || c.youtube_id
            FROM youtube.channel c WHERE m.id = c.id AND m.provider_url = ''
            """,
            """
            UPDATE core.media m SET provider_url = v.youtube_url
            FROM youtube.video v WHERE m.id = v.id AND m.provider_url = ''
            """,
            """
            UPDATE core.media m
            SET provider_url = 'https://www.youtube.com/playlist?list=' || p.youtube_id
            FROM youtube.playlist p WHERE m.id = p.id AND m.provider_url = ''
            """,
        ),
    ),
    Migration(
        version=23,
        name="backfill_missing_youtube_video_durations",
        # YouTube's listed durations were never parsed, so videos were stored without one.
        # Use the duration measured from the downloaded file where there is one.
        statements=(
            "UPDATE core.video c SET duration_ms = c.real_duration_ms "
            "FROM youtube.video v WHERE v.id = c.id "
            "AND (c.duration_ms IS NULL OR c.duration_ms = 0) AND c.real_duration_ms > 0",
            "UPDATE youtube.video SET duration_ms = real_duration_ms "
            "WHERE (duration_ms IS NULL OR duration_ms = 0) AND real_duration_ms > 0",
        ),
    ),
)
