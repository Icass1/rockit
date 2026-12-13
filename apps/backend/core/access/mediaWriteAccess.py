"""Persist provider-neutral basic media in core tables."""

from dataclasses import asdict

from sqlalchemy import text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.album import CoreAlbumRow
from core.access.db.ormModels.artist import CoreArtistRow
from core.access.db.ormModels.artist_genre import CoreArtistGenreRow
from core.access.db.ormModels.collection_item import CoreCollectionItemRow
from core.access.db.ormModels.collection_item_disabled import CoreCollectionItemDisabledRow
from core.access.db.ormModels.collection_item_expanded import CoreCollectionItemExpandedRow
from core.access.db.ormModels.genre import CoreGenreRow
from core.access.db.ormModels.media_artist import CoreMediaArtistRow
from core.access.db.ormModels.media_summary import CoreMediaSummaryRow
from core.access.db.ormModels.playlist import CorePlaylistRow
from core.access.db.ormModels.playlist_contributor import CorePlaylistContributorRow
from core.access.db.ormModels.song import CoreSongRow
from core.access.db.ormModels.station import CoreStationRow
from core.access.db.ormModels.station_codec import CoreStationCodecRow
from core.access.db.ormModels.station_country import CoreStationCountryRow
from core.access.db.ormModels.station_tag import CoreStationTagRow
from core.access.db.ormModels.station_tag_link import CoreStationTagLinkRow
from core.access.db.ormModels.video import CoreVideoRow
from core.models.mediaWriteData import CollectionItemsWriteData, MediaWriteData
from core.utils.safeAsyncCall import safe_async
from result import Result

# Providers register their module path, optionally behind the bootstrap package prefix.
_OWNED_BY_BUSINESS = (
    "split_part(regexp_replace(provider.module, '^(apps\\.)?backend\\.', ''), '.', 1) = :business"
)


class MediaWriteAccess:
    @staticmethod
    @safe_async
    async def get_owned_ids_async(
        session: AsyncSession, business: str, media_ids: list[int], public_ids: list[str]
    ) -> Result[list[int]]:
        """Keep only core media identities that belong to the given provider business."""
        if not media_ids and not public_ids:
            return Result[list[int]].ok([])
        await session.flush()
        rows = await session.execute(
            text(
                f"""
                SELECT media.id FROM core.media media
                JOIN core.provider provider ON provider.id = media.provider_id
                WHERE {_OWNED_BY_BUSINESS}
                    AND (media.id = ANY(CAST(:ids AS integer[]))
                        OR media.public_id = ANY(CAST(:public_ids AS text[])))
                ORDER BY media.id
                """
            ),
            {"business": business, "ids": media_ids, "public_ids": public_ids},
        )
        return Result[list[int]].ok(list(rows.scalars()))

    @staticmethod
    @safe_async
    async def list_owned_ids_async(
        session: AsyncSession, business: str, after_id: int, limit: int
    ) -> Result[list[int]]:
        """Page through a provider business's core media identities in ID order."""
        rows = await session.execute(
            text(
                f"""
                SELECT media.id FROM core.media media
                JOIN core.provider provider ON provider.id = media.provider_id
                WHERE {_OWNED_BY_BUSINESS} AND media.id > :after_id
                ORDER BY media.id
                LIMIT :limit
                """
            ),
            {"business": business, "after_id": after_id, "limit": limit},
        )
        return Result[list[int]].ok(list(rows.scalars()))

    @staticmethod
    @safe_async
    async def save_items_async(
        session: AsyncSession, data: CollectionItemsWriteData
    ) -> Result[bool]:
        """Replace individual collection entries and their per-user state."""
        if not data.item_keys:
            return Result[bool].ok(True)
        await session.execute(
            text(
                """
                SELECT id FROM core.media WHERE id = ANY(CAST(:ids AS integer[]))
                ORDER BY id FOR UPDATE
                """
            ),
            {"ids": data.parent_ids},
        )
        current = [item.source_key for item in data.items]
        await session.execute(
            text(
                """
                DELETE FROM core.collection_item
                WHERE source_key = ANY(CAST(:keys AS text[]))
                    AND NOT source_key = ANY(CAST(:current AS text[]))
                """
            ),
            {"keys": data.item_keys, "current": current},
        )
        await session.execute(
            text(
                """
                DELETE FROM core.collection_item_disabled
                WHERE source_key = ANY(CAST(:keys AS text[]))
                """
            ),
            {"keys": current},
        )
        await session.execute(
            text(
                """
                DELETE FROM core.collection_item_expanded
                WHERE source_key = ANY(CAST(:keys AS text[]))
                """
            ),
            {"keys": current},
        )
        if data.items:
            statement = insert(CoreCollectionItemRow)
            statement = statement.on_conflict_do_update(
                index_elements=["source_key"],
                set_={
                    "parent_id": statement.excluded.parent_id,
                    "media_id": statement.excluded.media_id,
                    "position": statement.excluded.position,
                    "added_at": statement.excluded.added_at,
                    "disabled": statement.excluded.disabled,
                },
            )
            await session.execute(statement, [asdict(row) for row in data.items])
        if data.disabled_items:
            await session.execute(
                insert(CoreCollectionItemDisabledRow).on_conflict_do_nothing(
                    index_elements=["source_key", "user_id"]
                ),
                [asdict(row) for row in data.disabled_items],
            )
        if data.expanded_items:
            await session.execute(
                insert(CoreCollectionItemExpandedRow).on_conflict_do_nothing(
                    index_elements=["source_key", "user_id"]
                ),
                [asdict(row) for row in data.expanded_items],
            )
        return Result[bool].ok(True)

    @staticmethod
    @safe_async
    async def save_async(session: AsyncSession, data: MediaWriteData) -> Result[bool]:
        if not data.media_ids and not data.artists:
            return Result[bool].ok(True)
        await session.execute(
            text(
                """
                SELECT id FROM core.media WHERE id = ANY(CAST(:ids AS integer[])) ORDER BY id FOR
                    UPDATE
                """
            ),
            {"ids": data.media_ids},
        )
        await session.execute(
            text("""
                DELETE FROM core.media_artist WHERE media_id = ANY(CAST(:ids AS integer[]))
                """),
            {"ids": data.media_ids},
        )
        await session.execute(
            text("""
                DELETE FROM core.artist_genre WHERE artist_key = ANY(CAST(:keys AS text[]))
                """),
            {"keys": data.genre_artist_keys},
        )
        await session.execute(
            text(
                """
                DELETE FROM core.collection_item WHERE (source_key = ANY(CAST(:keys AS text[])) OR
                    parent_id = ANY(CAST(:playlist_ids AS integer[]))) AND NOT (source_key =
                    ANY(CAST(:current AS text[])))
                """
            ),
            {
                "keys": data.album_item_keys,
                "playlist_ids": data.playlist_ids,
                "current": [item.source_key for item in data.items],
            },
        )
        await session.execute(
            text(
                """
                DELETE FROM core.playlist_contributor WHERE playlist_id = ANY(CAST(:ids AS
                    integer[]))
                """
            ),
            {"ids": data.playlist_ids},
        )
        await session.execute(
            text(
                """
                DELETE FROM core.collection_item_disabled WHERE source_key IN (SELECT source_key
                    FROM core.collection_item WHERE parent_id = ANY(CAST(:ids AS integer[])))
                """
            ),
            {"ids": data.playlist_ids},
        )
        await session.execute(
            text(
                """
                DELETE FROM core.collection_item_expanded WHERE source_key IN (SELECT source_key
                    FROM core.collection_item WHERE parent_id = ANY(CAST(:ids AS integer[])))
                """
            ),
            {"ids": data.playlist_ids},
        )
        await session.execute(
            text(
                """
                DELETE FROM core.station_tag_link WHERE station_id = ANY(CAST(:ids AS integer[]))
                """
            ),
            {"ids": [station.id for station in data.stations]},
        )
        await session.execute(
            text("""
                DELETE FROM core.media_summary WHERE id = ANY(CAST(:ids AS integer[]))
                """),
            {"ids": data.removed_ids},
        )
        await session.execute(
            text("""
                DELETE FROM core.playlist WHERE id = ANY(CAST(:ids AS integer[]))
                """),
            {"ids": data.removed_ids},
        )
        if data.summaries:
            statement = insert(CoreMediaSummaryRow)
            statement = statement.on_conflict_do_update(
                index_elements=["id"],
                set_={
                    "name": statement.excluded.name,
                    "image_id": statement.excluded.image_id,
                    "provider_url": statement.excluded.provider_url,
                },
            )
            await session.execute(statement, [asdict(row) for row in data.summaries])
        if data.albums:
            statement = insert(CoreAlbumRow)
            statement = statement.on_conflict_do_update(
                index_elements=["id"],
                set_={
                    "release_date": statement.excluded.release_date,
                },
            )
            await session.execute(statement, [asdict(row) for row in data.albums])
        if data.songs:
            statement = insert(CoreSongRow)
            statement = statement.on_conflict_do_update(
                index_elements=["id"],
                set_={
                    "album_id": statement.excluded.album_id,
                    "duration_ms": statement.excluded.duration_ms,
                    "real_duration_ms": statement.excluded.real_duration_ms,
                    "disc_number": statement.excluded.disc_number,
                    "track_number": statement.excluded.track_number,
                    "storage_object_id": statement.excluded.storage_object_id,
                },
            )
            await session.execute(statement, [asdict(row) for row in data.songs])
        if data.videos:
            statement = insert(CoreVideoRow)
            statement = statement.on_conflict_do_update(
                index_elements=["id"],
                set_={
                    "duration_ms": statement.excluded.duration_ms,
                    "real_duration_ms": statement.excluded.real_duration_ms,
                    "storage_object_id": statement.excluded.storage_object_id,
                },
            )
            await session.execute(statement, [asdict(row) for row in data.videos])
        if data.playlists:
            statement = insert(CorePlaylistRow)
            statement = statement.on_conflict_do_update(
                index_elements=["id"],
                set_={
                    "description": statement.excluded.description,
                    "owner_id": statement.excluded.owner_id,
                    "owner_name": statement.excluded.owner_name,
                    "is_public": statement.excluded.is_public,
                },
            )
            await session.execute(statement, [asdict(row) for row in data.playlists])
        if data.artists:
            statement = insert(CoreArtistRow)
            statement = statement.on_conflict_do_update(
                index_elements=["source_key"],
                set_={
                    "media_id": statement.excluded.media_id,
                    "name": statement.excluded.name,
                    "image_id": statement.excluded.image_id,
                    "provider_url": statement.excluded.provider_url,
                },
            )
            await session.execute(statement, [asdict(row) for row in data.artists])
        if data.genres:
            statement = insert(CoreGenreRow)
            statement = statement.on_conflict_do_update(
                index_elements=["source_key"],
                set_={
                    "name": statement.excluded.name,
                },
            )
            await session.execute(statement, [asdict(row) for row in data.genres])
        if data.credits:
            statement = insert(CoreMediaArtistRow)
            statement = statement.on_conflict_do_nothing(index_elements=["media_id", "artist_key"])
            await session.execute(statement, [asdict(row) for row in data.credits])
        if data.artist_genres:
            statement = insert(CoreArtistGenreRow)
            statement = statement.on_conflict_do_nothing(index_elements=["artist_key", "genre_key"])
            await session.execute(statement, [asdict(row) for row in data.artist_genres])
        if data.items:
            statement = insert(CoreCollectionItemRow)
            statement = statement.on_conflict_do_update(
                index_elements=["source_key"],
                set_={
                    "parent_id": statement.excluded.parent_id,
                    "media_id": statement.excluded.media_id,
                    "position": statement.excluded.position,
                    "added_at": statement.excluded.added_at,
                    "disabled": statement.excluded.disabled,
                },
            )
            await session.execute(statement, [asdict(row) for row in data.items])
        if data.contributors:
            statement = insert(CorePlaylistContributorRow)
            statement = statement.on_conflict_do_update(
                index_elements=["playlist_id", "user_id"],
                set_={
                    "role_key": statement.excluded.role_key,
                },
            )
            await session.execute(statement, [asdict(row) for row in data.contributors])
        if data.disabled_items:
            statement = insert(CoreCollectionItemDisabledRow)
            statement = statement.on_conflict_do_nothing(index_elements=["source_key", "user_id"])
            await session.execute(statement, [asdict(row) for row in data.disabled_items])
        if data.expanded_items:
            statement = insert(CoreCollectionItemExpandedRow)
            statement = statement.on_conflict_do_update(
                index_elements=["source_key", "user_id"],
                set_={
                    "is_expanded": statement.excluded.is_expanded,
                },
            )
            await session.execute(statement, [asdict(row) for row in data.expanded_items])
        if data.countries:
            statement = insert(CoreStationCountryRow)
            statement = statement.on_conflict_do_update(
                index_elements=["source_key"],
                set_={
                    "name": statement.excluded.name,
                    "country_code": statement.excluded.country_code,
                },
            )
            await session.execute(statement, [asdict(row) for row in data.countries])
        if data.codecs:
            statement = insert(CoreStationCodecRow)
            statement = statement.on_conflict_do_update(
                index_elements=["source_key"],
                set_={
                    "name": statement.excluded.name,
                },
            )
            await session.execute(statement, [asdict(row) for row in data.codecs])
        if data.tags:
            statement = insert(CoreStationTagRow)
            statement = statement.on_conflict_do_update(
                index_elements=["source_key"],
                set_={
                    "name": statement.excluded.name,
                },
            )
            await session.execute(statement, [asdict(row) for row in data.tags])
        if data.stations:
            statement = insert(CoreStationRow)
            statement = statement.on_conflict_do_update(
                index_elements=["id"],
                set_={
                    "stream_url": statement.excluded.stream_url,
                    "image_url": statement.excluded.image_url,
                    "homepage": statement.excluded.homepage,
                    "bitrate": statement.excluded.bitrate,
                    "geo_lat": statement.excluded.geo_lat,
                    "geo_long": statement.excluded.geo_long,
                    "country_key": statement.excluded.country_key,
                    "codec_key": statement.excluded.codec_key,
                },
            )
            await session.execute(statement, [asdict(row) for row in data.stations])
        if data.station_tags:
            statement = insert(CoreStationTagLinkRow)
            statement = statement.on_conflict_do_nothing(index_elements=["station_id", "tag_key"])
            await session.execute(statement, [asdict(row) for row in data.station_tags])
        return Result[bool].ok(True)

    @staticmethod
    @safe_async
    async def clear_files_async(session: AsyncSession, media_ids: list[int]) -> Result[bool]:
        await session.execute(
            text(
                """
                UPDATE core.song SET storage_object_id=NULL WHERE id = ANY(CAST(:ids AS
                    integer[]))
                """
            ),
            {"ids": media_ids},
        )
        await session.execute(
            text(
                """
                UPDATE core.video SET storage_object_id=NULL WHERE id = ANY(CAST(:ids AS
                    integer[]))
                """
            ),
            {"ids": media_ids},
        )
        return Result[bool].ok(True)
