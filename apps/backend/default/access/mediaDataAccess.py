"""Read this provider's basic records for explicit core updates."""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.models.mediaWriteData import (
    CollectionItemData,
    CollectionItemDisabledData,
    CollectionItemExpandedData,
    CollectionItemsWriteData,
    MediaSummaryData,
    MediaWriteData,
    PlaylistContributorData,
    PlaylistData,
)
from core.utils.safeAsyncCall import safe_async
from result import Result

ITEM_KEY_PREFIX = "default_schema.playlist_media:"

# Each query selects entries by a WHERE clause over playlist_media row ``s``.
_ITEMS_SQL = """
    SELECT
        :prefix || s.id::text AS source_key,
        s.playlist_id AS parent_id,
        s.media_id AS media_id,
        s.position AS position,
        s.date_added AS added_at,
        FALSE AS disabled
    FROM default_schema.playlist_media s
    WHERE {where}
"""
_DISABLED_SQL = """
    SELECT :prefix || d.playlist_media_id::text AS source_key, d.user_id AS user_id
    FROM default_schema.user_disabled_playlist_media d
    JOIN default_schema.playlist_media s ON s.id = d.playlist_media_id
    WHERE {where}
"""
_EXPANDED_SQL = """
    SELECT
        :prefix || e.playlist_media_id::text AS source_key,
        e.user_id AS user_id,
        e.is_expanded AS is_expanded
    FROM default_schema.user_playlist_media_expanded e
    JOIN default_schema.playlist_media s ON s.id = e.playlist_media_id
    WHERE {where}
"""
_BY_PLAYLIST = "s.playlist_id = ANY(CAST(:ids AS integer[]))"
_BY_ITEM = "s.id = ANY(CAST(:ids AS integer[]))"


class MediaDataAccess:
    @staticmethod
    @safe_async
    async def get_async(
        session: AsyncSession,
        media_ids: list[int],
    ) -> Result[MediaWriteData]:
        """Read basic records for media IDs that core confirmed this provider owns."""
        ids = sorted(set(media_ids))
        data = MediaWriteData(media_ids=ids)
        if not ids:
            return Result[MediaWriteData].ok(data)
        rows = await session.execute(
            text("""
                SELECT s.id AS id, s.name AS name, s.image_id AS image_id, '' AS provider_url
                FROM default_schema.playlist s
                WHERE s.id = ANY(CAST(:ids AS integer[]))
                ORDER BY s.id FOR UPDATE OF s
            """),
            {"ids": ids},
        )
        data.summaries.extend(MediaSummaryData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text(_ITEMS_SQL.format(where=_BY_PLAYLIST)), {"ids": ids, "prefix": ITEM_KEY_PREFIX}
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
                WHERE s.id = ANY(CAST(:ids AS integer[]))
            """),
            {"ids": ids},
        )
        data.playlists.extend(PlaylistData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT s.playlist_id AS playlist_id, s.user_id AS user_id, s.role_key AS role_key
                FROM default_schema.playlist_contributor s
                WHERE s.playlist_id = ANY(CAST(:ids AS integer[]))
            """),
            {"ids": ids},
        )
        data.contributors.extend(PlaylistContributorData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text(_DISABLED_SQL.format(where=_BY_PLAYLIST)), {"ids": ids, "prefix": ITEM_KEY_PREFIX}
        )
        data.disabled_items.extend(
            CollectionItemDisabledData(**dict(row)) for row in rows.mappings()
        )
        rows = await session.execute(
            text(_EXPANDED_SQL.format(where=_BY_PLAYLIST)), {"ids": ids, "prefix": ITEM_KEY_PREFIX}
        )
        data.expanded_items.extend(
            CollectionItemExpandedData(**dict(row)) for row in rows.mappings()
        )
        data.playlist_ids = ids
        found = {playlist.id for playlist in data.playlists}
        data.removed_ids = [media_id for media_id in ids if media_id not in found]
        return Result[MediaWriteData].ok(data)

    @staticmethod
    @safe_async
    async def get_items_async(
        session: AsyncSession, item_ids: list[int]
    ) -> Result[CollectionItemsWriteData]:
        """Read individual playlist entries; entries that no longer exist are removed."""
        await session.flush()
        ids = sorted(set(item_ids))
        data = CollectionItemsWriteData(item_keys=[f"{ITEM_KEY_PREFIX}{item}" for item in ids])
        if not ids:
            return Result[CollectionItemsWriteData].ok(data)
        params = {"ids": ids, "prefix": ITEM_KEY_PREFIX}
        rows = await session.execute(text(_ITEMS_SQL.format(where=_BY_ITEM)), params)
        data.items.extend(CollectionItemData(**dict(row)) for row in rows.mappings())
        data.parent_ids = sorted({item.parent_id for item in data.items})
        rows = await session.execute(text(_DISABLED_SQL.format(where=_BY_ITEM)), params)
        data.disabled_items.extend(
            CollectionItemDisabledData(**dict(row)) for row in rows.mappings()
        )
        rows = await session.execute(text(_EXPANDED_SQL.format(where=_BY_ITEM)), params)
        data.expanded_items.extend(
            CollectionItemExpandedData(**dict(row)) for row in rows.mappings()
        )
        return Result[CollectionItemsWriteData].ok(data)
