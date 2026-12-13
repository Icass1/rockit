"""Read this provider's basic records for explicit core updates."""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.models.mediaWriteData import (
    AlbumData,
    ArtistData,
    CollectionItemData,
    MediaArtistData,
    MediaSummaryData,
    MediaWriteData,
    SongData,
    VideoData,
)
from core.utils.safeAsyncCall import safe_async
from result import Result


class MediaDataAccess:
    @staticmethod
    @safe_async
    async def get_async(
        session: AsyncSession,
        media_ids: list[int] | None = None,
        public_ids: list[str] | None = None,
    ) -> Result[MediaWriteData]:
        await session.flush()
        identities = await session.execute(
            text("""
                SELECT media.id FROM core.media media
                JOIN core.provider provider ON provider.id=media.provider_id
                WHERE provider.module=:module
                    AND (media.id = ANY(CAST(:ids AS integer[]))
                         OR media.public_id = ANY(CAST(:public_ids AS text[])))
            """),
            {"module": "rockit", "ids": media_ids or [], "public_ids": public_ids or []},
        )
        ids = list(identities.scalars())
        if ids:
            albums = await session.execute(
                text(
                    """
                SELECT DISTINCT album_id FROM rockit.song WHERE id = ANY(CAST(:media_ids AS
                    integer[])) AND album_id IS NOT NULL
                """
                ),
                {"media_ids": ids},
            )
            ids.extend(albums.scalars())
        ids = sorted(set(ids))
        data = MediaWriteData(media_ids=ids)
        if not ids:
            return Result[MediaWriteData].ok(data)
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS id,
                    s.name AS name,
                    s.image_id AS image_id,
                    '' AS provider_url
                FROM rockit.album s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                ORDER BY s.id FOR UPDATE OF s
                """),
            {"media_ids": ids},
        )
        data.summaries.extend(MediaSummaryData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS id,
                    s.name AS name,
                    s.image_id AS image_id,
                    '' AS provider_url
                FROM rockit.song s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                ORDER BY s.id FOR UPDATE OF s
                """),
            {"media_ids": ids},
        )
        data.summaries.extend(MediaSummaryData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS id,
                    s.name AS name,
                    s.image_id AS image_id,
                    '' AS provider_url
                FROM rockit.video s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                ORDER BY s.id FOR UPDATE OF s
                """),
            {"media_ids": ids},
        )
        data.summaries.extend(MediaSummaryData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    'rockit.artist:' || s.id::text AS source_key,
                    NULL AS media_id,
                    s.name AS name,
                    s.image_id AS image_id,
                    '' AS provider_url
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
                WHERE c.video_id = ANY(CAST(:media_ids AS integer[]))))
                ORDER BY s.id FOR UPDATE OF s
                """),
            {"media_ids": ids},
        )
        data.artists.extend(ArtistData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    'rockit.song:' || s.id::text AS source_key,
                    s.album_id AS parent_id,
                    s.id AS media_id,
                    s.disc_number::bigint * 1000000 + s.track_number AS POSITION,
                    s.date_added AS added_at,
                    FALSE AS disabled
                FROM rockit.song s
                WHERE (s.album_id IS NOT NULL)
                    AND (s.id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.items.extend(CollectionItemData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS id,
                    s.release_date AS release_date
                FROM rockit.album s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.albums.extend(AlbumData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS id,
                    s.album_id AS album_id,
                    s.duration_ms AS duration_ms,
                    s.disc_number AS disc_number,
                    s.track_number AS track_number,
                    s.storage_object_id AS storage_object_id
                FROM rockit.song s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.songs.extend(SongData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS id,
                    s.duration_ms AS duration_ms,
                    s.storage_object_id AS storage_object_id
                FROM rockit.video s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.videos.extend(VideoData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.song_id AS media_id,
                    'rockit.artist:' || s.artist_id::text AS artist_key
                FROM rockit.song_artists s
                WHERE (s.song_id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.credits.extend(MediaArtistData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.album_id AS media_id,
                    'rockit.artist:' || s.artist_id::text AS artist_key
                FROM rockit.album_artists s
                WHERE (s.album_id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.credits.extend(MediaArtistData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.video_id AS media_id,
                    'rockit.artist:' || s.artist_id::text AS artist_key
                FROM rockit.video_artists s
                WHERE (s.video_id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.credits.extend(MediaArtistData(**dict(row)) for row in rows.mappings())
        data.album_item_keys = [f"rockit.song:{media_id}" for media_id in ids]
        data.playlist_ids = [playlist.id for playlist in data.playlists]
        return Result[MediaWriteData].ok(data)
