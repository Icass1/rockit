"""Move Rockit's own playlists into the core tables.

Playlists created in Rockit have no outside source, so core becomes their only record.
Entry IDs are kept so existing per-user state still points at the same entries. This copy
must run before the provider copies: they take new core.playlist_media IDs from the
sequence, which would otherwise collide with the kept IDs. The old default_schema tables
are left in place and are no longer written.
"""

from core.models.databaseMigration import Migration

MIGRATIONS = (
    Migration(
        version=13,
        name="copy_default_playlists_into_core",
        statements=(
            """
            DO $$
            BEGIN
                -- Databases created after this change never had the old tables.
                IF to_regclass('default_schema.playlist') IS NULL THEN
                    RETURN;
                END IF;

                INSERT INTO core.playlist (
                    id, name, description, image_id, owner_id, is_public
                )
                SELECT p.id, p.name, p.description, p.image_id, p.owner_id, p.is_public
                FROM default_schema.playlist p
                ON CONFLICT (id) DO NOTHING;

                INSERT INTO core.playlist_media (
                    id, playlist_id, media_id, position, added_at, disabled
                )
                SELECT pm.id, pm.playlist_id, pm.media_id, pm.position, pm.date_added, FALSE
                FROM default_schema.playlist_media pm
                ON CONFLICT (id) DO NOTHING;

                PERFORM setval(
                    pg_get_serial_sequence('core.playlist_media', 'id'),
                    GREATEST((SELECT COALESCE(MAX(id), 0) FROM core.playlist_media), 1)
                );

                INSERT INTO core.playlist_contributor (playlist_id, user_id, role_key)
                SELECT c.playlist_id, c.user_id, c.role_key
                FROM default_schema.playlist_contributor c
                ON CONFLICT DO NOTHING;

                INSERT INTO core.playlist_media_disabled (playlist_media_id, user_id)
                SELECT d.playlist_media_id, d.user_id
                FROM default_schema.user_disabled_playlist_media d
                ON CONFLICT DO NOTHING;

                INSERT INTO core.playlist_media_expanded (
                    playlist_media_id, user_id, is_expanded
                )
                SELECT e.playlist_media_id, e.user_id, e.is_expanded
                FROM default_schema.user_playlist_media_expanded e
                ON CONFLICT DO NOTHING;
            END $$
            """,
        ),
    ),
)
