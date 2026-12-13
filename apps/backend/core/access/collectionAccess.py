from typing import Any

from sqlalchemy import (
    Integer,
    String,
    any_,
    bindparam,
    delete,
    exists,
    func,
    insert,
    literal,
    or_,
    select,
    text,
    update,
)
from sqlalchemy.dialects.postgresql import ARRAY, array
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import ColumnElement
from sqlalchemy.sql.selectable import CTE, Subquery

from core.access.adminSearchAccess import AdminSearchAccess
from core.access.catalogAccess import CatalogAccess
from core.access.db.shared_metadata import shared_metadata
from core.framework.models.collection import CollectionEntry, CollectionRecord
from core.framework.models.queue import QueueItem
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class CollectionAccess:
    @staticmethod
    def _visible(user_id: int) -> ColumnElement[bool]:
        """SQL predicate shared by browsing, traversal, search, and queue creation."""
        media = shared_metadata.tables["core.media"]
        playlists = shared_metadata.tables["core.playlist"]
        contributors = shared_metadata.tables["core.playlist_contributor"]
        return ~exists(
            select(playlists.c.id).where(
                playlists.c.id == media.c.id,
                playlists.c.is_public.is_(False),
                playlists.c.owner_id.is_distinct_from(user_id),
                ~exists(
                    select(contributors.c.playlist_id).where(
                        contributors.c.playlist_id == playlists.c.id,
                        contributors.c.user_id == user_id,
                    )
                ).correlate(playlists),
            )
        ).correlate(media)

    @staticmethod
    def visibility(user_id: int) -> ColumnElement[bool]:
        return CollectionAccess._visible(user_id=user_id)

    @staticmethod
    def _names() -> Subquery:
        metadata = shared_metadata.tables["core.media_summary"]
        return select(metadata.c.id, metadata.c.name).subquery("collection_names")

    @staticmethod
    def _edges(user_id: int) -> CTE:
        edges = shared_metadata.tables["core.collection_item"]
        disabled = shared_metadata.tables["core.collection_item_disabled"]
        return (
            select(edges.c.parent_id, edges.c.media_id, edges.c.position, edges.c.added_at)
            .where(
                edges.c.disabled.is_(False),
                ~exists(
                    select(disabled.c.source_key).where(
                        disabled.c.source_key == edges.c.source_key,
                        disabled.c.user_id == user_id,
                    )
                ),
            )
            .cte("collection_edges")
            .prefix_with("NOT MATERIALIZED", dialect="postgresql")
        )

    @staticmethod
    def search_sources(user_id: int) -> tuple[Subquery, CTE, ColumnElement[bool]]:
        """Expose the shared name index, filtered edges and visibility to Library search."""
        return (
            CollectionAccess._names(),
            CollectionAccess._edges(user_id=user_id),
            CollectionAccess._visible(user_id=user_id),
        )

    @staticmethod
    @safe_async
    async def playable_counts_async(
        session: AsyncSession, public_ids: list[str], user_id: int
    ) -> Result[dict[str, int]]:
        """Count playable occurrences in several collection graphs in one query."""
        if not public_ids:
            return Result[dict[str, int]].ok({})
        media = shared_metadata.tables["core.media"]
        edges = CollectionAccess._edges(user_id=user_id)
        descendants = (
            select(
                media.c.public_id.label("root_public_id"),
                media.c.id.label("media_id"),
                media.c.media_type_key,
                array([media.c.id]).label("path"),
            )
            .where(
                media.c.public_id.in_(public_ids),
                media.c.media_type_key.in_((2, 3)),
                CollectionAccess._visible(user_id=user_id),
            )
            .cte("playable_descendants", recursive=True)
        )
        # UNION ALL retains repeated entries; a per-path guard breaks collection cycles.
        descendants = descendants.union_all(
            select(
                descendants.c.root_public_id,
                media.c.id,
                media.c.media_type_key,
                descendants.c.path + array([media.c.id]),
            )
            .join(edges, edges.c.parent_id == descendants.c.media_id)
            .join(media, media.c.id == edges.c.media_id)
            .where(
                descendants.c.media_type_key.in_((2, 3)),
                ~(media.c.id == any_(descendants.c.path)),
                CollectionAccess._visible(user_id=user_id),
            )
        )
        rows = await session.execute(
            select(
                descendants.c.root_public_id,
                func.count().filter(descendants.c.media_type_key.in_((4, 5, 6))),
            ).group_by(descendants.c.root_public_id)
        )
        return Result[dict[str, int]].ok({row[0]: row[1] for row in rows.all()})

    @staticmethod
    @safe_async
    async def records_async(
        session: AsyncSession, public_ids: list[str], user_id: int
    ) -> Result[list[CollectionRecord]]:
        """Fetch provider-neutral collection summaries from core only."""
        fetched = await CatalogAccess.read_async(
            session=session, public_ids=public_ids, user_id=user_id
        )
        if fetched.is_not_ok():
            logger.error("Collection catalog read failed: %s", fetched.info())
            return Result[list[CollectionRecord]].from_result(fetched)
        batch = fetched.result()
        records: dict[int, CollectionRecord] = {}
        for public_id in public_ids:
            row = batch.media.get(public_id)
            if row is None:
                continue
            image = batch.images.get(row["image_id"], {})
            owner_image = batch.images.get(row["owner_image_id"], {})
            artists: list[dict[str, Any]] = []
            for credit in batch.credits.get(row["id"], []):
                credit_image = batch.images.get(credit["image_id"], {})
                artists.append(
                    dict(
                        provider=credit["provider_name"],
                        publicId=credit["public_id"] or "",
                        name=credit["name"],
                        dominantColor=credit_image.get("dominant_color", ""),
                        url=f"/artist/{credit['public_id']}" if credit["public_id"] else "",
                        providerUrl=credit["provider_url"],
                        image_public_id=credit_image.get("public_id"),
                    )
                )
            owner_public_id = row["owner_public_id"]
            owner_info = (
                dict(
                    provider="Core",
                    publicId=owner_public_id,
                    name=row["owner_username"],
                    dominantColor=owner_image.get("dominant_color", ""),
                    url=f"/user/{owner_public_id}",
                    providerUrl="",
                    image_public_id=owner_image.get("public_id"),
                )
                if owner_public_id
                else None
            )
            records[row["id"]] = CollectionRecord(
                id=row["id"],
                public_id=public_id,
                provider_id=row["provider_id"],
                media_type_key=row["media_type_key"],
                name=row["name"],
                data=dict(
                    provider_name=row["provider_name"],
                    provider_url=row["provider_url"],
                    image_public_id=image.get("public_id"),
                    image_color=image.get("dominant_color", ""),
                    release_date=row["release_date"] or "",
                    description=row["description"],
                    owner=row["owner_name"],
                    owner_info=owner_info,
                    artists=artists,
                    contributors=[
                        dict(
                            userPublicId=c["public_id"], username=c["username"], role=c["role_key"]
                        )
                        for c in row.get("contributors", [])
                    ],
                    undownloaded_count=row["undownloaded_count"],
                ),
            )
        collection_ids = [r.id for r in records.values() if r.media_type_key in (2, 3)]
        if collection_ids:
            edges = CollectionAccess._edges(user_id=user_id)
            media = shared_metadata.tables["core.media"]
            counts = await session.execute(
                select(edges.c.parent_id, func.count())
                .join(
                    media,
                    media.c.id == edges.c.media_id,
                )
                .where(
                    edges.c.parent_id.in_(collection_ids),
                    CollectionAccess._visible(user_id=user_id),
                )
                .group_by(edges.c.parent_id)
            )
            for parent_id, count in counts:
                records[parent_id].data["item_count"] = count
        return Result[list[CollectionRecord]].ok(list(records.values()))

    @staticmethod
    @safe_async
    async def entries_async(
        session: AsyncSession,
        parent_id: int,
        user_id: int,
        offset: int = 0,
        limit: int = 100,
        query: str = "",
        recursive: bool = False,
    ) -> Result[tuple[list[CollectionEntry], int]]:
        """Apply search, permissions, count, and pagination in SQL before hydration."""
        edges = CollectionAccess._edges(user_id=user_id)
        media = shared_metadata.tables["core.media"]
        if recursive or query.strip():
            reachable = select(literal(parent_id).label("id")).cte("reachable", recursive=True)
            reachable = reachable.union(
                select(edges.c.media_id)
                .join(reachable, reachable.c.id == edges.c.parent_id)
                .join(media, media.c.id == edges.c.media_id)
                .where(CollectionAccess._visible(user_id=user_id))
            )
            parents = select(reachable.c.id)
        else:
            parents = select(literal(parent_id))
        stmt = (
            select(edges)
            .join(media, media.c.id == edges.c.media_id)
            .where(
                edges.c.parent_id.in_(parents),
                CollectionAccess._visible(user_id=user_id),
            )
        )
        if query.strip():
            fragment = AdminSearchAccess.get_search_index_fragment()
            if not fragment:
                return Result(code=ResultCode.OK, message="OK", result=([], 0))
            index = (
                text(fragment)
                .columns(
                    internal_id=Integer,
                    public_id=String,
                    name=String,
                    subtitle=String,
                    media_type_key=Integer,
                    provider_name=String,
                    image_id=Integer,
                )
                .subquery("collection_search")
            )
            stmt = stmt.where(
                exists(
                    select(index.c.internal_id).where(
                        index.c.internal_id == edges.c.media_id,
                        index.c.media_type_key == media.c.media_type_key,
                        or_(
                            index.c.name.icontains(query.strip(), autoescape=True),
                            index.c.subtitle.icontains(query.strip(), autoescape=True),
                            index.c.public_id.icontains(query.strip(), autoescape=True),
                        ),
                    )
                ).correlate(edges, media)
            )
        total = (
            await session.execute(select(func.count()).select_from(stmt.subquery()))
        ).scalar_one()
        if not recursive:
            stmt = (
                stmt.order_by(edges.c.parent_id, edges.c.position, edges.c.media_id)
                .offset(offset)
                .limit(limit)
            )
        rows = (await session.execute(stmt)).mappings().all()
        entries = [CollectionEntry(**dict(r)) for r in rows]
        if entries and not recursive:
            membership = shared_metadata.tables["core.collection_item"]
            expanded = shared_metadata.tables["core.collection_item_expanded"]
            values = await session.execute(
                select(
                    membership.c.parent_id,
                    membership.c.position,
                    expanded.c.is_expanded,
                )
                .join(expanded, expanded.c.source_key == membership.c.source_key)
                .where(
                    expanded.c.user_id == user_id,
                    membership.c.parent_id.in_({e.parent_id for e in entries}),
                )
            )
            expanded_map = {(parent, position): value for parent, position, value in values}
            for entry in entries:
                entry.expanded = expanded_map.get((entry.parent_id, entry.position), False)

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=(entries, total),
        )

    @staticmethod
    @safe_async
    async def public_ids_async(session: AsyncSession, ids: list[int]) -> Result[dict[int, str]]:
        """Map internal identifiers in one query."""
        media = shared_metadata.tables["core.media"]
        rows = await session.execute(
            select(media.c.id, media.c.public_id).where(
                media.c.id == any_(bindparam("ids", type_=ARRAY(Integer)))
            ),
            dict(ids=ids),
        )
        return Result(
            code=ResultCode.OK,
            message="OK",
            result={row[0]: row[1] for row in rows.all()},
        )

    @staticmethod
    @safe_async
    async def save_queue_async(
        session: AsyncSession,
        user_id: int,
        queue_items: list[QueueItem],
        start_by_queue_type: dict[int, int],
    ) -> Result[int]:
        """Serialize replacement per user and commit queue and selection atomically."""
        users = shared_metadata.tables["core.user"]
        queue = shared_metadata.tables["core.user_queue"]
        queue_type = (
            await session.execute(
                select(users.c.queue_type_key).where(users.c.id == user_id).with_for_update()
            )
        ).scalar_one()
        await session.execute(delete(queue).where(queue.c.user_id == user_id))
        values = [
            dict(
                user_id=user_id,
                media_id=item.media_id,
                list_media_id=item.list_id,
                queue_id=item.queue_id,
                sorted_index=item.sorted_index,
                random_index=item.random_index,
                start_time_ms=item.start_time_ms,
                end_time_ms=item.end_time_ms,
            )
            for item in queue_items
        ]
        for offset in range(0, len(values), 500):
            await session.execute(insert(queue), values[offset : offset + 500])
        selected = next(
            item for item in queue_items if item.queue_id == start_by_queue_type[queue_type]
        )
        await session.execute(
            update(users)
            .where(users.c.id == user_id)
            .values(
                current_queue_id=selected.queue_id,
                current_time_ms=selected.start_time_ms or 0,
            )
        )
        await session.commit()
        return Result(code=ResultCode.OK, message="OK", result=queue_type)
