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
                FROM core.media_artist
                WHERE media_id = ANY(CAST(:media_ids AS integer[]))
                """
            ),
            {"media_ids": media_ids},
        )
        await session.execute(
            text(
                """
                DELETE
                FROM core.collection_item item
                WHERE (item.parent_id = ANY(CAST(:media_ids AS integer[]))
                       AND item.source_key LIKE 'youtube.playlist_video:%')
                    AND NOT EXISTS
                        (SELECT 1
                         FROM youtube.playlist_video s
                         WHERE TRUE
                             AND item.source_key = ('youtube.playlist_video:' ||
                    s.playlist_id::text || ':' || s.video_id::text))
                """
            ),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.artist (source_key,
                                      media_id, name, image_id, provider_url)
                SELECT 'youtube.channel:' || s.id::text, s.id, s.name, s.image_id,
                       'https://www.youtube.com/channel/' || s.youtube_id
                FROM youtube.channel s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))
                       OR s.id IN
                           (SELECT c.channel_id
                            FROM youtube.video c
                            WHERE c.id = ANY(CAST(:media_ids AS integer[])))) ON CONFLICT
                    (source_key) DO
                    UPDATE
                    SET media_id=EXCLUDED.media_id, name=EXCLUDED.name,
                    image_id=EXCLUDED.image_id,
                        provider_url=EXCLUDED.provider_url
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.media_summary (id,
                                      name, image_id, provider_url)
                SELECT s.id, s.name, s.image_id, s.youtube_url
                FROM youtube.video s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (id) DO
                    UPDATE
                    SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                        provider_url=EXCLUDED.provider_url
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.media_summary (id,
                                      name, image_id, provider_url)
                SELECT s.id, s.name, s.image_id,
                       'https://www.youtube.com/playlist?list=' || s.youtube_id
                FROM youtube.playlist s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (id) DO
                    UPDATE
                    SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                        provider_url=EXCLUDED.provider_url
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.media_summary (id,
                                      name, image_id, provider_url)
                SELECT s.id, s.name, s.image_id,
                       'https://www.youtube.com/channel/' || s.youtube_id
                FROM youtube.channel s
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
                SELECT 'youtube.playlist_video:' || s.playlist_id::text || ':' ||
                    s.video_id::text, s.playlist_id, s.video_id, s.video_id, s.added_at,
                    s.disabled
                FROM youtube.playlist_video s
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
                INSERT INTO core.video (id,
                                      duration_ms, real_duration_ms, storage_object_id)
                SELECT s.id, s.duration_ms, s.real_duration_ms, s.storage_object_id
                FROM youtube.video s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (id) DO
                    UPDATE
                    SET duration_ms=EXCLUDED.duration_ms,
                    real_duration_ms=EXCLUDED.real_duration_ms,
                        storage_object_id=EXCLUDED.storage_object_id
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.playlist (id,
                                      description, owner_name, is_public)
                SELECT s.id, s.description, s.owner, TRUE
                FROM youtube.playlist s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (id) DO
                    UPDATE
                    SET description=EXCLUDED.description, owner_name=EXCLUDED.owner_name,
                    is_public=EXCLUDED.is_public
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.media_artist (media_id,
                                      artist_key)
                SELECT s.id, 'youtube.channel:' || s.channel_id::text
                FROM youtube.video s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (media_id,
                                                                               artist_key) DO
                    NOTHING
                """),
            {"media_ids": media_ids},
        )
        return Result[bool].ok(True)
