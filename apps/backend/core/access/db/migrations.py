"""Versioned database migrations."""

from importlib import import_module
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine

from core.models.databaseMigration import Migration
from logger import logger

_CORE_MIGRATIONS: tuple[Migration, ...] = (
    Migration(
        version=1,
        name="remove_notification_source_key",
        statements=(
            "ALTER TABLE IF EXISTS core.notification "
            "DROP CONSTRAINT IF EXISTS notification_user_source_uq",
            "ALTER TABLE IF EXISTS core.notification DROP COLUMN IF EXISTS source_key",
        ),
    ),
    Migration(
        version=2,
        name="add_user_listening_heatmap_preference",
        statements=(
            'ALTER TABLE core."user" ADD COLUMN IF NOT EXISTS '
            "show_listening_heatmap BOOLEAN NOT NULL DEFAULT TRUE",
        ),
    ),
    Migration(
        version=3,
        name="add_user_theme_preference",
        statements=(
            'ALTER TABLE core."user" ADD COLUMN IF NOT EXISTS '
            "theme VARCHAR(16) NOT NULL DEFAULT 'dark'",
            'ALTER TABLE core."user" DROP CONSTRAINT IF EXISTS user_theme_check',
            'ALTER TABLE core."user" ADD CONSTRAINT user_theme_check '
            "CHECK (theme IN ('dark', 'light', 'system'))",
        ),
    ),
    Migration(
        version=4,
        name="index_recommendation_candidates",
        statements=(
            "CREATE INDEX IF NOT EXISTS ix_recommendation_listened_media_user_date "
            "ON core.user_media_listened (media_id, user_id, date_added)",
            "CREATE INDEX IF NOT EXISTS ix_recommendation_liked_user_date "
            "ON core.user_liked_media (user_id, date_added) INCLUDE (media_id)",
            # Playlist membership indexes now live on core.playlist_media in its model.
        ),
    ),
    Migration(
        version=5,
        name="persist_recording_content_ratings",
        statements=(
            "ALTER TABLE core.media ADD COLUMN IF NOT EXISTS is_explicit BOOLEAN",
            "ALTER TABLE core.media ADD COLUMN IF NOT EXISTS explicit_source VARCHAR(128)",
            "ALTER TABLE core.media ADD COLUMN IF NOT EXISTS "
            "explicit_manual BOOLEAN NOT NULL DEFAULT FALSE",
        ),
    ),
    Migration(
        version=6,
        name="unique_storage_object_original_key",
        statements=(
            "DO $$ BEGIN "
            "IF NOT EXISTS (SELECT 1 FROM pg_constraint "
            "WHERE conrelid = 'core.storage_object'::regclass AND contype = 'u' "
            "AND conkey = ARRAY[(SELECT attnum FROM pg_attribute "
            "WHERE attrelid = 'core.storage_object'::regclass "
            "AND attname = 'original_key')]) THEN "
            "ALTER TABLE core.storage_object "
            "ADD CONSTRAINT storage_object_original_key_key UNIQUE (original_key); "
            "END IF; END $$",
        ),
    ),
    Migration(
        version=9,
        name="index_stats_v2_listening_intervals",
        statements=(
            "CREATE INDEX IF NOT EXISTS ix_user_media_listen_interval_user_date "
            "ON core.user_media_listen_interval (user_id, date_added) "
            "INCLUDE (media_id, time_ms_start, time_ms_end)",
        ),
    ),
    Migration(
        version=10,
        name="persist_reviewed_media_genre",
        statements=(
            "ALTER TABLE core.media ADD COLUMN IF NOT EXISTS reviewed_genre VARCHAR(2000)",
        ),
    ),
    Migration(
        version=11,
        name="add_queue_time_bounds",
        statements=(
            "ALTER TABLE core.user_queue ADD COLUMN IF NOT EXISTS start_time_ms INTEGER",
            "ALTER TABLE core.user_queue ADD COLUMN IF NOT EXISTS end_time_ms INTEGER",
        ),
    ),
    # Core media tables are created by create_all. Each provider's own migration then
    # copies its existing records into them once (versions 13-19).
    Migration(
        version=12,
        name="add_core_media_provider_url",
        statements=(
            "ALTER TABLE core.media ADD COLUMN IF NOT EXISTS provider_url VARCHAR "
            "NOT NULL DEFAULT ''",
        ),
    ),
    Migration(
        version=20,
        name="add_user_loudness_normalization_preference",
        statements=(
            'ALTER TABLE core."user" ADD COLUMN IF NOT EXISTS '
            "normalize_loudness BOOLEAN NOT NULL DEFAULT TRUE",
        ),
    ),
    Migration(
        version=24,
        name="add_user_mobile_start_page_preference",
        statements=(
            'ALTER TABLE core."user" ADD COLUMN IF NOT EXISTS '
            "mobile_start_in_library BOOLEAN NOT NULL DEFAULT FALSE",
        ),
    ),
    Migration(
        version=25,
        name="add_user_library_organization",
        statements=(
            'ALTER TABLE core."user" ADD COLUMN IF NOT EXISTS '
            "library_organization JSONB NOT NULL DEFAULT '{}'::jsonb",
        ),
    ),
    # The folder tables are created by create_all; this fills them from the JSON document.
    Migration(
        version=26,
        name="move_library_organization_to_tables",
        statements=(
            'ALTER TABLE core."user" '
            "ADD COLUMN IF NOT EXISTS library_view VARCHAR(16) NOT NULL DEFAULT 'masonry', "
            "ADD COLUMN IF NOT EXISTS library_sort VARCHAR(16) NOT NULL DEFAULT 'default', "
            "ADD COLUMN IF NOT EXISTS library_filter VARCHAR(16) NOT NULL DEFAULT 'all'",
            'UPDATE core."user" SET '
            "library_view = COALESCE(library_organization->>'view', 'masonry'), "
            "library_sort = COALESCE(library_organization->>'sort', 'default'), "
            "library_filter = COALESCE(library_organization->>'filter', 'all') "
            "WHERE library_organization <> '{}'::jsonb",
            'ALTER TABLE core."user" '
            "DROP CONSTRAINT IF EXISTS user_library_view_check, "
            "DROP CONSTRAINT IF EXISTS user_library_sort_check, "
            "DROP CONSTRAINT IF EXISTS user_library_filter_check",
            'ALTER TABLE core."user" '
            "ADD CONSTRAINT user_library_view_check "
            "CHECK (library_view IN ('masonry', 'grid', 'folders')), "
            "ADD CONSTRAINT user_library_sort_check "
            "CHECK (library_sort IN ('default', 'asc', 'desc', 'recent')), "
            "ADD CONSTRAINT user_library_filter_check "
            "CHECK (library_filter IN ('all', 'albums', 'playlists', 'songs', 'videos', "
            "'stations', 'shared', 'offline'))",
            # Folder ids were chosen by clients and only unique per user, so folders get new ones.
            "CREATE TEMPORARY TABLE library_folder_import ON COMMIT DROP AS "
            "SELECT u.id AS user_id, folder.position, folder.value->>'id' AS client_id, "
            "folder.value->>'parentId' AS client_parent_id, folder.value->>'name' AS name, "
            "folder.value->>'color' AS color, "
            "REPLACE(gen_random_uuid()::text, '-', '') AS public_id "
            'FROM core."user" u CROSS JOIN LATERAL '
            "jsonb_array_elements(COALESCE(u.library_organization->'folders', '[]'::jsonb)) "
            "WITH ORDINALITY AS folder(value, position)",
            "INSERT INTO core.user_library_folder (public_id, user_id, name, color) "
            "SELECT public_id, user_id, name, color FROM library_folder_import "
            "ORDER BY user_id, position",
            "UPDATE core.user_library_folder AS folder SET parent_id = parent.id "
            "FROM library_folder_import item "
            "JOIN library_folder_import parent_item ON parent_item.user_id = item.user_id "
            "AND parent_item.client_id = item.client_parent_id "
            "JOIN core.user_library_folder parent ON parent.public_id = parent_item.public_id "
            "WHERE folder.public_id = item.public_id",
            "INSERT INTO core.user_library_folder_media (user_id, media_id, folder_id) "
            "SELECT u.id, library.media_id, folder.id "
            'FROM core."user" u CROSS JOIN LATERAL '
            "jsonb_each_text(COALESCE(u.library_organization->'locations', '{}'::jsonb)) "
            "AS location(media_public_id, client_id) "
            "JOIN core.media media ON media.public_id = location.media_public_id "
            "JOIN core.user_library_media library "
            "ON library.user_id = u.id AND library.media_id = media.id "
            "JOIN library_folder_import item "
            "ON item.user_id = u.id AND item.client_id = location.client_id "
            "JOIN core.user_library_folder folder ON folder.public_id = item.public_id",
            'ALTER TABLE core."user" DROP COLUMN library_organization',
        ),
    ),
    # Folders are part of every view, so they are no longer a view of their own.
    Migration(
        version=27,
        name="remove_library_folders_view",
        statements=(
            "UPDATE core.\"user\" SET library_view = 'masonry' WHERE library_view = 'folders'",
            'ALTER TABLE core."user" DROP CONSTRAINT IF EXISTS user_library_view_check',
            'ALTER TABLE core."user" ADD CONSTRAINT user_library_view_check '
            "CHECK (library_view IN ('masonry', 'grid'))",
        ),
    ),
    # Existing videos start as 16:9; the update-video-aspect-ratios command then sets the
    # real values.
    Migration(
        version=28,
        name="add_core_video_aspect_ratio",
        statements=(
            "ALTER TABLE core.video ADD COLUMN IF NOT EXISTS aspect_ratio DOUBLE PRECISION",
            "UPDATE core.video SET aspect_ratio = 16.0 / 9 WHERE aspect_ratio IS NULL",
            "ALTER TABLE core.video ALTER COLUMN aspect_ratio SET NOT NULL",
        ),
    ),
    Migration(
        version=29,
        name="library_folder_gradients",
        statements=("ALTER TABLE core.user_library_folder ALTER COLUMN color TYPE VARCHAR(40)",),
    ),
    Migration(
        version=30,
        name="library_folder_friend_links",
        statements=(
            "ALTER TABLE core.user_library_folder "
            "ADD COLUMN IF NOT EXISTS share_token VARCHAR(48) UNIQUE",
        ),
    ),
    # core.download becomes the work queue of the separate downloader service.
    Migration(
        version=31,
        name="download_work_queue",
        statements=(
            "ALTER TABLE core.download "
            "ADD COLUMN IF NOT EXISTS replace_existing BOOLEAN NOT NULL DEFAULT FALSE, "
            "ADD COLUMN IF NOT EXISTS play_requested BOOLEAN NOT NULL DEFAULT FALSE, "
            "ADD COLUMN IF NOT EXISTS available_at TIMESTAMPTZ, "
            "ADD COLUMN IF NOT EXISTS worker_id VARCHAR(32), "
            "ADD COLUMN IF NOT EXISTS lease_expires_at TIMESTAMPTZ",
            "CREATE INDEX IF NOT EXISTS ix_download_queue "
            "ON core.download (play_requested DESC, id) WHERE status_key NOT IN (3, 4, 8)",
        ),
    ),
)


def _provider_migrations() -> tuple[Migration, ...]:
    """Discover installed providers' migrations without importing concrete providers in core."""
    backend_root = Path(__file__).resolve().parents[3]
    migrations: list[Migration] = []
    for path in sorted(backend_root.glob("*/access/db/migrations.py")):
        if path == Path(__file__).resolve():
            continue
        module_name = ".".join(path.relative_to(backend_root).with_suffix("").parts)
        module = import_module(module_name)
        migrations.extend(module.MIGRATIONS)
    return tuple(migrations)


MIGRATIONS: tuple[Migration, ...] = tuple(
    sorted((*_CORE_MIGRATIONS, *_provider_migrations()), key=lambda item: item.version)
)


def validate_migrations() -> None:
    """Validate migration metadata before the database can use it."""

    versions = [migration.version for migration in MIGRATIONS]
    if versions != sorted(set(versions)):
        raise ValueError("Database migrations must have unique, ascending versions")


validate_migrations()


async def apply_migrations_async(engine: AsyncEngine) -> None:
    """Apply each pending migration exactly once in version order.

    Migration execution and its history record share one transaction. A
    transaction-level advisory lock prevents two application processes
    from applying the same migration concurrently during startup.
    """

    async with engine.begin() as conn:
        await conn.execute(
            text("SELECT pg_advisory_xact_lock(hashtext(:lock_key))"),
            {"lock_key": "rockit-database-migrations"},
        )
        await conn.execute(
            text(
                "CREATE TABLE IF NOT EXISTS core.database_migrations ("
                "version INTEGER PRIMARY KEY, "
                "name VARCHAR NOT NULL, "
                "applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()"
                ")"
            )
        )
        applied_result = await conn.execute(
            text("SELECT version FROM core.database_migrations ORDER BY version")
        )
        applied_versions = {row[0] for row in applied_result}

        for migration in MIGRATIONS:
            if migration.version in applied_versions:
                continue

            logger.info(
                "Applying database migration %s: %s",
                migration.version,
                migration.name,
            )
            for statement_index, statement in enumerate(migration.statements, start=1):
                try:
                    await conn.execute(text(statement))
                except Exception as e:
                    logger.error(
                        f"Error applying database migration {migration.version} "
                        f"({migration.name}), statement {statement_index}: {e}",
                        exc_info=True,
                    )
                    raise

            await conn.execute(
                text(
                    "INSERT INTO core.database_migrations (version, name) VALUES (:version, :name)"
                ),
                {"version": migration.version, "name": migration.name},
            )


async def is_current_async(engine: AsyncEngine) -> bool:
    """Whether the backend has applied every migration this code knows."""
    async with engine.connect() as conn:
        if await conn.scalar(text("SELECT to_regclass('core.database_migrations')")) is None:
            return False
        applied = await conn.scalars(text("SELECT version FROM core.database_migrations"))
        return {migration.version for migration in MIGRATIONS} <= set(applied.all())
