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
                           (SELECT 'spotify_scrapper.track:' || unnest(CAST(:media_ids AS
                    integer[]))::text))
                    AND NOT EXISTS
                        (SELECT 1
                         FROM spotify_scrapper.track s
                         WHERE s.album_id IS NOT NULL
                             AND item.source_key = ('spotify_scrapper.track:' || s.id::text))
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
                       AND item.source_key LIKE 'spotify_scrapper.playlist_track:%')
                    AND NOT EXISTS
                        (SELECT 1
                         FROM spotify_scrapper.playlist_track s
                         WHERE TRUE
                             AND item.source_key = ('spotify_scrapper.playlist_track:' ||
                    s.playlist_id::text || ':' || s.song_id::text))
                """
            ),
            {"media_ids": media_ids},
        )
        await session.execute(
            text(
                """
                DELETE
                FROM core.artist_genre
                WHERE artist_key IN
                        (SELECT 'spotify_scrapper.artist:' || s.id::text
                         FROM spotify_scrapper.artist s
                         WHERE s.id = ANY(CAST(:media_ids AS integer[]))
                             OR s.id IN
                                 (SELECT c.artist_id
                                  FROM spotify_scrapper.track_artist c
                                  WHERE c.track_id = ANY(CAST(:media_ids AS integer[])))
                             OR s.id IN
                                 (SELECT c.artist_id
                                  FROM spotify_scrapper.album_artist c
                                  WHERE c.album_id = ANY(CAST(:media_ids AS integer[]))))
                """
            ),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.artist (source_key,
                                      media_id, name, image_id, provider_url)
                SELECT 'spotify_scrapper.artist:' || s.id::text, s.id, s.name, s.image_id,
                       'https://open.spotify.com/artist/' || s.spotify_id
                FROM spotify_scrapper.artist s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))
                       OR s.id IN
                           (SELECT c.artist_id
                            FROM spotify_scrapper.track_artist c
                            WHERE c.track_id = ANY(CAST(:media_ids AS integer[])))
                       OR s.id IN
                           (SELECT c.artist_id
                            FROM spotify_scrapper.album_artist c
                            WHERE c.album_id = ANY(CAST(:media_ids AS integer[])))) ON CONFLICT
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
                INSERT INTO core.genre (source_key, name)
                SELECT 'spotify_scrapper.genre:' || s.id::text, s.name
                FROM spotify_scrapper.genre s
                WHERE (s.id IN
                           (SELECT ag.genre_id
                            FROM spotify_scrapper.artist_genre ag
                            WHERE ag.artist_id IN
                                    (SELECT s.id
                                     FROM spotify_scrapper.artist s
                                     WHERE s.id = ANY(CAST(:media_ids AS integer[]))
                                         OR s.id IN
                                             (SELECT c.artist_id
                                              FROM spotify_scrapper.track_artist c
                                              WHERE c.track_id = ANY(CAST(:media_ids AS
                    integer[])))
                                         OR s.id IN
                                             (SELECT c.artist_id
                                              FROM spotify_scrapper.album_artist c
                                              WHERE c.album_id = ANY(CAST(:media_ids AS
                    integer[])))))) ON CONFLICT (source_key) DO
                    UPDATE
                    SET name=EXCLUDED.name
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.media_summary (id,
                                      name, image_id, provider_url)
                SELECT s.id, s.name, s.image_id,
                       'https://open.spotify.com/album/' || s.spotify_id
                FROM spotify_scrapper.album s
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
                SELECT s.id, s.name, NULL,
                       'https://open.spotify.com/track/' || s.spotify_id
                FROM spotify_scrapper.track s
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
                       'https://open.spotify.com/playlist/' || s.spotify_id
                FROM spotify_scrapper.playlist s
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
                       'https://open.spotify.com/artist/' || s.spotify_id
                FROM spotify_scrapper.artist s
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
                SELECT 'spotify_scrapper.track:' || s.id::text, s.album_id, s.id,
                       s.disc_number::bigint * 1000000 + s.track_number, s.date_added, FALSE
                FROM spotify_scrapper.track s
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
                INSERT INTO core.collection_item (source_key,
                                      parent_id, media_id, POSITION, added_at, disabled)
                SELECT 'spotify_scrapper.playlist_track:' || s.playlist_id::text || ':' ||
                    s.song_id::text, s.playlist_id, s.song_id, s.song_id, s.added_at, s.disabled
                FROM spotify_scrapper.playlist_track s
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
                INSERT INTO core.album (id, release_date)
                SELECT s.id, s.release_date
                FROM spotify_scrapper.album s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (id) DO
                    UPDATE
                    SET release_date=EXCLUDED.release_date
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.song (id,
                                      album_id, duration_ms, real_duration_ms,
                                      disc_number, track_number, storage_object_id)
                SELECT s.id, s.album_id, s.duration_ms, s.real_duration_ms, s.disc_number,
                       s.track_number, s.storage_object_id
                FROM spotify_scrapper.track s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (id) DO
                    UPDATE
                    SET album_id=EXCLUDED.album_id, duration_ms=EXCLUDED.duration_ms,
                        real_duration_ms=EXCLUDED.real_duration_ms,
                    disc_number=EXCLUDED.disc_number,
                        track_number=EXCLUDED.track_number,
                    storage_object_id=EXCLUDED.storage_object_id
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.playlist (id,
                                      description, owner_name, is_public)
                SELECT s.id, s.description, s.owner, TRUE
                FROM spotify_scrapper.playlist s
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
                SELECT s.track_id, 'spotify_scrapper.artist:' || s.artist_id::text
                FROM spotify_scrapper.track_artist s
                WHERE (s.track_id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (media_id,
                                                                                     artist_key)
                    DO NOTHING
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.media_artist (media_id,
                                      artist_key)
                SELECT s.album_id, 'spotify_scrapper.artist:' || s.artist_id::text
                FROM spotify_scrapper.album_artist s
                WHERE (s.album_id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (media_id,
                                                                                     artist_key)
                    DO NOTHING
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.artist_genre (artist_key,
                                      genre_key)
                SELECT 'spotify_scrapper.artist:' || s.artist_id::text, 'spotify_scrapper.genre:'
                    || s.genre_id::text
                FROM spotify_scrapper.artist_genre s
                WHERE (s.artist_id IN
                           (SELECT s.id
                            FROM spotify_scrapper.artist s
                            WHERE s.id = ANY(CAST(:media_ids AS integer[]))
                                OR s.id IN
                                    (SELECT c.artist_id
                                     FROM spotify_scrapper.track_artist c
                                     WHERE c.track_id = ANY(CAST(:media_ids AS integer[])))
                                OR s.id IN
                                    (SELECT c.artist_id
                                     FROM spotify_scrapper.album_artist c
                                     WHERE c.album_id = ANY(CAST(:media_ids AS integer[]))))) ON
                    CONFLICT (artist_key,
                genre_key) DO NOTHING
                """),
            {"media_ids": media_ids},
        )
        return Result[bool].ok(True)
