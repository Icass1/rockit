"""Read this provider's basic records for explicit core updates."""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.models.mediaWriteData import (
    ArtistData,
    CollectionItemData,
    MediaArtistData,
    MediaSummaryData,
    MediaWriteData,
    PlaylistData,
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
            {"module": "youtube", "ids": media_ids or [], "public_ids": public_ids or []},
        )
        ids = list(identities.scalars())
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
                    s.youtube_url AS provider_url
                FROM youtube.video s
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
                    'https://www.youtube.com/playlist?list=' || s.youtube_id AS provider_url
                FROM youtube.playlist s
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
                    'https://www.youtube.com/channel/' || s.youtube_id AS provider_url
                FROM youtube.channel s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                ORDER BY s.id FOR UPDATE OF s
                """),
            {"media_ids": ids},
        )
        data.summaries.extend(MediaSummaryData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    'youtube.channel:' || s.id::text AS source_key,
                    s.id AS media_id,
                    s.name AS name,
                    s.image_id AS image_id,
                    'https://www.youtube.com/channel/' || s.youtube_id AS provider_url
                FROM youtube.channel s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))
                    OR s.id IN
                    (SELECT c.channel_id
                FROM youtube.video c
                WHERE c.id = ANY(CAST(:media_ids AS integer[]))))
                ORDER BY s.id FOR UPDATE OF s
                """),
            {"media_ids": ids},
        )
        data.artists.extend(ArtistData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    'youtube.playlist_video:' || s.playlist_id::text || ':' ||
                    s.video_id::text AS source_key,
                    s.playlist_id AS parent_id,
                    s.video_id AS media_id,
                    s.video_id AS POSITION,
                    s.added_at AS added_at,
                    s.disabled AS disabled
                FROM youtube.playlist_video s
                WHERE (s.playlist_id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.items.extend(CollectionItemData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS id,
                    s.duration_ms AS duration_ms,
                    s.real_duration_ms AS real_duration_ms,
                    s.storage_object_id AS storage_object_id
                FROM youtube.video s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.videos.extend(VideoData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS id,
                    s.description AS description,
                    s.owner AS owner_name,
                    TRUE AS is_public
                FROM youtube.playlist s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.playlists.extend(PlaylistData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS media_id,
                    'youtube.channel:' || s.channel_id::text AS artist_key
                FROM youtube.video s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.credits.extend(MediaArtistData(**dict(row)) for row in rows.mappings())
        data.playlist_ids = [playlist.id for playlist in data.playlists]
        return Result[MediaWriteData].ok(data)
