"""One-time backfill of this provider's basic core media records."""

from core.models.databaseMigration import Migration

MIGRATIONS = (
    Migration(
        version=17,
        name="backfill_youtube_core_media",
        statements=(
            """
            LOCK TABLE youtube.channel, youtube.playlist, youtube.playlist_video,
                youtube.video IN SHARE ROW EXCLUSIVE MODE
            """,
            """
            INSERT INTO core.artist (source_key,
                                  media_id, name, image_id, provider_url)
            SELECT 'youtube.channel:' || s.id::text, s.id, s.name, s.image_id,
                   'https://www.youtube.com/channel/' || s.youtube_id
            FROM youtube.channel s
            WHERE TRUE ON CONFLICT (source_key) DO
                UPDATE
                SET media_id=EXCLUDED.media_id, name=EXCLUDED.name,
                image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.media_summary (id,
                                  name, image_id, provider_url)
            SELECT s.id, s.name, s.image_id, s.youtube_url
            FROM youtube.video s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.media_summary (id,
                                  name, image_id, provider_url)
            SELECT s.id, s.name, s.image_id,
                   'https://www.youtube.com/playlist?list=' || s.youtube_id
            FROM youtube.playlist s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.media_summary (id,
                                  name, image_id, provider_url)
            SELECT s.id, s.name, s.image_id,
                   'https://www.youtube.com/channel/' || s.youtube_id
            FROM youtube.channel s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.collection_item (source_key,
                                  parent_id, media_id, POSITION, added_at, disabled)
            SELECT 'youtube.playlist_video:' || s.playlist_id::text || ':' ||
                s.video_id::text, s.playlist_id, s.video_id, s.video_id, s.added_at,
                s.disabled
            FROM youtube.playlist_video s
            WHERE TRUE ON CONFLICT (source_key) DO
                UPDATE
                SET parent_id=EXCLUDED.parent_id, media_id=EXCLUDED.media_id,
                POSITION=EXCLUDED.position,
            added_at=EXCLUDED.added_at,
            disabled=EXCLUDED.disabled
            """,
            """
            INSERT INTO core.video (id,
                                  duration_ms, real_duration_ms, storage_object_id)
            SELECT s.id, s.duration_ms, s.real_duration_ms, s.storage_object_id
            FROM youtube.video s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET duration_ms=EXCLUDED.duration_ms,
                real_duration_ms=EXCLUDED.real_duration_ms,
                    storage_object_id=EXCLUDED.storage_object_id
            """,
            """
            INSERT INTO core.playlist (id,
                                  description, owner_name, is_public)
            SELECT s.id, s.description, s.owner, TRUE
            FROM youtube.playlist s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET description=EXCLUDED.description, owner_name=EXCLUDED.owner_name,
                is_public=EXCLUDED.is_public
            """,
            """
            INSERT INTO core.media_artist (media_id,
                                  artist_key)
            SELECT s.id, 'youtube.channel:' || s.channel_id::text
            FROM youtube.video s
            WHERE TRUE ON CONFLICT (media_id, artist_key) DO NOTHING
            """,
        ),
    ),
)
