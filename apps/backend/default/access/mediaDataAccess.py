"""Read this provider's basic records for explicit core updates."""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.models.mediaWriteData import (
    CollectionItemData,
    CollectionItemDisabledData,
    CollectionItemExpandedData,
    MediaSummaryData,
    MediaWriteData,
    PlaylistContributorData,
    PlaylistData,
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
            {"module": "default", "ids": media_ids or [], "public_ids": public_ids or []},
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
                    '' AS provider_url
                FROM default_schema.playlist s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                ORDER BY s.id FOR UPDATE OF s
                """),
            {"media_ids": ids},
        )
        data.summaries.extend(MediaSummaryData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    'default_schema.playlist_media:' || s.id::text AS source_key,
                    s.playlist_id AS parent_id,
                    s.media_id AS media_id,
                    s.position AS POSITION,
                    s.date_added AS added_at,
                    FALSE AS disabled
                FROM default_schema.playlist_media s
                WHERE (s.playlist_id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.items.extend(CollectionItemData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS id,
                    s.description AS description,
                    s.owner_id AS owner_id,
                    s.is_public AS is_public
                FROM default_schema.playlist s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.playlists.extend(PlaylistData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.playlist_id AS playlist_id,
                    s.user_id AS user_id,
                    s.role_key AS role_key
                FROM default_schema.playlist_contributor s
                WHERE (s.playlist_id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.contributors.extend(PlaylistContributorData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    'default_schema.playlist_media:' || s.playlist_media_id::text AS source_key,
                    s.user_id AS user_id
                FROM default_schema.user_disabled_playlist_media s
                WHERE (s.playlist_media_id IN
                    (SELECT id
                FROM default_schema.playlist_media
                WHERE playlist_id = ANY(CAST(:media_ids AS integer[]))))
                """),
            {"media_ids": ids},
        )
        data.disabled_items.extend(
            CollectionItemDisabledData(**dict(row)) for row in rows.mappings()
        )
        rows = await session.execute(
            text("""
                SELECT
                    'default_schema.playlist_media:' || s.playlist_media_id::text AS source_key,
                    s.user_id AS user_id,
                    s.is_expanded AS is_expanded
                FROM default_schema.user_playlist_media_expanded s
                WHERE (s.playlist_media_id IN
                    (SELECT id
                FROM default_schema.playlist_media
                WHERE playlist_id = ANY(CAST(:media_ids AS integer[]))))
                """),
            {"media_ids": ids},
        )
        data.expanded_items.extend(
            CollectionItemExpandedData(**dict(row)) for row in rows.mappings()
        )
        data.playlist_ids = ids
        found = {playlist.id for playlist in data.playlists}
        data.removed_ids = [media_id for media_id in ids if media_id not in found]
        return Result[MediaWriteData].ok(data)
