"""Explicit core updates called by this provider's write operations."""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.utils.safeAsyncCall import safe_async
from result import Result


class CoreMediaAccess:
    @staticmethod
    @safe_async
    async def update_async(session: AsyncSession, media_ids: list[int]) -> Result[bool]:
        """Copy the changed provider records to core in the caller's transaction."""
        if not media_ids:
            return Result[bool].ok(True)
        await session.flush()
        # Serialize relationship replacements for the same media record.
        await session.execute(
            text(
                "SELECT id FROM core.media WHERE id = ANY(CAST(:media_ids AS integer[])) "
                "ORDER BY id FOR UPDATE"
            ),
            {"media_ids": media_ids},
        )
        await session.execute(
            text(
                """
                DELETE
                FROM core.collection_item item
                WHERE (item.parent_id = ANY(CAST(:media_ids AS integer[]))
                       AND item.source_key LIKE 'default_schema.playlist_media:%')
                    AND NOT EXISTS
                        (SELECT 1
                         FROM default_schema.playlist_media s
                         WHERE TRUE
                             AND item.source_key = ('default_schema.playlist_media:' ||
                    s.id::text))
                """
            ),
            {"media_ids": media_ids},
        )
        await session.execute(
            text(
                """
                DELETE
                FROM core.playlist_contributor
                WHERE playlist_id = ANY(CAST(:media_ids AS integer[]))
                """
            ),
            {"media_ids": media_ids},
        )
        await session.execute(
            text(
                """
                DELETE
                FROM core.collection_item_disabled
                WHERE source_key IN
                        (SELECT source_key
                         FROM core.collection_item
                         WHERE parent_id = ANY(CAST(:media_ids AS integer[])))
                """
            ),
            {"media_ids": media_ids},
        )
        await session.execute(
            text(
                """
                DELETE
                FROM core.collection_item_expanded
                WHERE source_key IN
                        (SELECT source_key
                         FROM core.collection_item
                         WHERE parent_id = ANY(CAST(:media_ids AS integer[])))
                """
            ),
            {"media_ids": media_ids},
        )
        await session.execute(
            text(
                """
                DELETE
                FROM core.media_summary
                WHERE id = ANY(CAST(:media_ids AS integer[]))
                    AND NOT EXISTS
                        (SELECT 1
                         FROM default_schema.playlist s
                         WHERE s.id = core.media_summary.id)
                """
            ),
            {"media_ids": media_ids},
        )
        await session.execute(
            text(
                """
                DELETE
                FROM core.playlist
                WHERE id = ANY(CAST(:media_ids AS integer[]))
                    AND NOT EXISTS
                        (SELECT 1
                         FROM default_schema.playlist s
                         WHERE s.id = core.playlist.id)
                """
            ),
            {"media_ids": media_ids},
        )
        await session.execute(
            text(
                """
                DELETE
                FROM core.collection_item
                WHERE parent_id = ANY(CAST(:media_ids AS integer[]))
                    AND NOT EXISTS
                        (SELECT 1
                         FROM default_schema.playlist s
                         WHERE s.id = parent_id)
                """
            ),
            {"media_ids": media_ids},
        )
        await session.execute(
            text(
                """
                DELETE
                FROM core.playlist_contributor
                WHERE playlist_id = ANY(CAST(:media_ids AS integer[]))
                    AND NOT EXISTS
                        (SELECT 1
                         FROM default_schema.playlist s
                         WHERE s.id = playlist_id)
                """
            ),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.media_summary (id,
                                      name, image_id, provider_url)
                SELECT s.id, s.name, s.image_id, ''
                FROM default_schema.playlist s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (id) DO
                    UPDATE
                    SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                        provider_url=EXCLUDED.provider_url
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.collection_item (source_key,
                                      parent_id, media_id, POSITION, added_at, disabled)
                SELECT 'default_schema.playlist_media:' || s.id::text, s.playlist_id, s.media_id,
                    s.position, s.date_added, FALSE
                FROM default_schema.playlist_media s
                WHERE (s.playlist_id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT
                    (source_key) DO
                    UPDATE
                    SET parent_id=EXCLUDED.parent_id, media_id=EXCLUDED.media_id,
                    POSITION=EXCLUDED.position,
                added_at=EXCLUDED.added_at,
                disabled=EXCLUDED.disabled
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.playlist (id,
                                      description, owner_id, is_public)
                SELECT s.id, s.description, s.owner_id, s.is_public
                FROM default_schema.playlist s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (id) DO
                    UPDATE
                    SET description=EXCLUDED.description, owner_id=EXCLUDED.owner_id,
                    is_public=EXCLUDED.is_public
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.playlist_contributor (playlist_id,
                                      user_id, role_key)
                SELECT s.playlist_id, s.user_id, s.role_key
                FROM default_schema.playlist_contributor s
                WHERE (s.playlist_id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT
                    (playlist_id,
                                                                                        user_id)
                    DO
                    UPDATE
                    SET role_key=EXCLUDED.role_key
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.collection_item_disabled (source_key,
                                      user_id)
                SELECT 'default_schema.playlist_media:' || s.playlist_media_id::text, s.user_id
                FROM default_schema.user_disabled_playlist_media s
                WHERE (s.playlist_media_id IN
                           (SELECT id
                            FROM default_schema.playlist_media
                            WHERE playlist_id = ANY(CAST(:media_ids AS integer[])))) ON CONFLICT
                    (source_key,
                user_id) DO NOTHING
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.collection_item_expanded (source_key,
                                      user_id, is_expanded)
                SELECT 'default_schema.playlist_media:' || s.playlist_media_id::text, s.user_id,
                    s.is_expanded
                FROM default_schema.user_playlist_media_expanded s
                WHERE (s.playlist_media_id IN
                           (SELECT id
                            FROM default_schema.playlist_media
                            WHERE playlist_id = ANY(CAST(:media_ids AS integer[])))) ON CONFLICT
                    (source_key,
                user_id) DO
                    UPDATE
                    SET is_expanded=EXCLUDED.is_expanded
                """),
            {"media_ids": media_ids},
        )
        return Result[bool].ok(True)
