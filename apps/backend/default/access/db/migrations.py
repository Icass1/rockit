"""One-time backfill of this provider's basic core media records."""

from core.models.databaseMigration import Migration

MIGRATIONS = (
    Migration(
        version=19,
        name="backfill_default_schema_core_media",
        statements=(
            """
            LOCK TABLE default_schema.playlist, default_schema.playlist_contributor,
                       default_schema.playlist_media,
                default_schema.user_disabled_playlist_media,
                       default_schema.user_playlist_media_expanded IN SHARE ROW EXCLUSIVE MODE
            """,
            """
            INSERT INTO core.media_summary (id,
                                  name, image_id, provider_url)
            SELECT s.id, s.name, s.image_id, ''
            FROM default_schema.playlist s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.collection_item (source_key,
                                  parent_id, media_id, POSITION, added_at, disabled)
            SELECT 'default_schema.playlist_media:' || s.id::text, s.playlist_id, s.media_id,
                s.position, s.date_added, FALSE
            FROM default_schema.playlist_media s
            WHERE TRUE ON CONFLICT (source_key) DO
                UPDATE
                SET parent_id=EXCLUDED.parent_id, media_id=EXCLUDED.media_id,
                POSITION=EXCLUDED.position,
            added_at=EXCLUDED.added_at,
            disabled=EXCLUDED.disabled
            """,
            """
            INSERT INTO core.playlist (id,
                                  description, owner_id, is_public)
            SELECT s.id, s.description, s.owner_id, s.is_public
            FROM default_schema.playlist s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET description=EXCLUDED.description, owner_id=EXCLUDED.owner_id,
                is_public=EXCLUDED.is_public
            """,
            """
            INSERT INTO core.playlist_contributor (playlist_id,
                                  user_id, role_key)
            SELECT s.playlist_id, s.user_id, s.role_key
            FROM default_schema.playlist_contributor s
            WHERE TRUE ON CONFLICT (playlist_id, user_id) DO
                UPDATE
                SET role_key=EXCLUDED.role_key
            """,
            """
            INSERT INTO core.collection_item_disabled (source_key,
                                  user_id)
            SELECT 'default_schema.playlist_media:' || s.playlist_media_id::text, s.user_id
            FROM default_schema.user_disabled_playlist_media s
            WHERE TRUE ON CONFLICT (source_key, user_id) DO NOTHING
            """,
            """
            INSERT INTO core.collection_item_expanded (source_key,
                                  user_id, is_expanded)
            SELECT 'default_schema.playlist_media:' || s.playlist_media_id::text, s.user_id,
                s.is_expanded
            FROM default_schema.user_playlist_media_expanded s
            WHERE TRUE ON CONFLICT (source_key, user_id) DO
                UPDATE
                SET is_expanded=EXCLUDED.is_expanded
            """,
        ),
    ),
)
