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
                WHERE (item.source_key IN
                           (SELECT 'rockit.song:' || unnest(CAST(:media_ids AS integer[]))::text))
                    AND NOT EXISTS
                        (SELECT 1
                         FROM rockit.song s
                         WHERE s.album_id IS NOT NULL
                             AND item.source_key = ('rockit.song:' || s.id::text))
                """
            ),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.artist (source_key,
                                      media_id, name, image_id, provider_url)
                SELECT 'rockit.artist:' || s.id::text, NULL, s.name, s.image_id, ''
                FROM rockit.artist s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))
                       OR s.id IN
                           (SELECT c.artist_id
                            FROM rockit.song_artists c
                            WHERE c.song_id = ANY(CAST(:media_ids AS integer[])))
                       OR s.id IN
                           (SELECT c.artist_id
                            FROM rockit.album_artists c
                            WHERE c.album_id = ANY(CAST(:media_ids AS integer[])))
                       OR s.id IN
                           (SELECT c.artist_id
                            FROM rockit.video_artists c
                            WHERE c.video_id = ANY(CAST(:media_ids AS integer[])))) ON CONFLICT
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
                SELECT s.id, s.name, s.image_id, ''
                FROM rockit.album s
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
                SELECT s.id, s.name, s.image_id, ''
                FROM rockit.song s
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
                SELECT s.id, s.name, s.image_id, ''
                FROM rockit.video s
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
                SELECT 'rockit.song:' || s.id::text, s.album_id, s.id,
                       s.disc_number::bigint * 1000000 + s.track_number, s.date_added, FALSE
                FROM rockit.song s
                WHERE (s.album_id IS NOT NULL)
                    AND (s.id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (source_key) DO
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
                INSERT INTO core.album (id, release_date)
                SELECT s.id, s.release_date
                FROM rockit.album s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (id) DO
                    UPDATE
                    SET release_date=EXCLUDED.release_date
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.song (id,
                                      album_id, duration_ms, disc_number, track_number,
                                      storage_object_id)
                SELECT s.id, s.album_id, s.duration_ms, s.disc_number, s.track_number,
                       s.storage_object_id
                FROM rockit.song s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (id) DO
                    UPDATE
                    SET album_id=EXCLUDED.album_id, duration_ms=EXCLUDED.duration_ms,
                        disc_number=EXCLUDED.disc_number, track_number=EXCLUDED.track_number,
                        storage_object_id=EXCLUDED.storage_object_id
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.video (id,
                                      duration_ms, storage_object_id)
                SELECT s.id, s.duration_ms, s.storage_object_id
                FROM rockit.video s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (id) DO
                    UPDATE
                    SET duration_ms=EXCLUDED.duration_ms,
                    storage_object_id=EXCLUDED.storage_object_id
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.media_artist (media_id,
                                      artist_key)
                SELECT s.song_id, 'rockit.artist:' || s.artist_id::text
                FROM rockit.song_artists s
                WHERE (s.song_id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (media_id,
                                                                                    artist_key) DO
                    NOTHING
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.media_artist (media_id,
                                      artist_key)
                SELECT s.album_id, 'rockit.artist:' || s.artist_id::text
                FROM rockit.album_artists s
                WHERE (s.album_id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (media_id,
                                                                                     artist_key)
                    DO NOTHING
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.media_artist (media_id,
                                      artist_key)
                SELECT s.video_id, 'rockit.artist:' || s.artist_id::text
                FROM rockit.video_artists s
                WHERE (s.video_id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (media_id,
                                                                                     artist_key)
                    DO NOTHING
                """),
            {"media_ids": media_ids},
        )
        return Result[bool].ok(True)

    @staticmethod
    @safe_async
    async def update_artists_async(session: AsyncSession, artist_ids: list[int]) -> Result[bool]:
        """Store local artist metadata even before it is linked to a recording."""
        if not artist_ids:
            return Result[bool].ok(True)
        await session.flush()
        await session.execute(
            text("""
                INSERT INTO core.artist (source_key, media_id, name, image_id, provider_url)
                SELECT 'rockit.artist:' || id::text, NULL, name, image_id, ''
                FROM rockit.artist WHERE id = ANY(CAST(:artist_ids AS integer[]))
                ON CONFLICT (source_key) DO UPDATE
                SET name=EXCLUDED.name, image_id=EXCLUDED.image_id
            """),
            {"artist_ids": artist_ids},
        )
        return Result[bool].ok(True)
