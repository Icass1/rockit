from collections import defaultdict
from math import isfinite
from random import shuffle
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.bookmarkAccess import BookmarkAccess
from core.access.collectionAccess import CollectionAccess
from core.enums.bookmarkModeEnum import BookmarkModeEnum
from core.enums.queueTypeEnum import QueueTypeEnum
from core.framework import providers
from core.framework.contentRating import ContentRatings
from core.framework.media.coreMedia import CoreMedia
from core.framework.media.image import Image
from core.framework.models.collection import CollectionEntry, CollectionRecord
from core.framework.models.queue import QueueItem
from core.responses.baseAlbumWithoutSongsResponse import BaseAlbumWithoutSongsResponse
from core.responses.baseAlbumWithSongsResponse import BaseAlbumWithSongsResponse
from core.responses.baseArtistResponse import BaseArtistResponse
from core.responses.basePlaylistForPlaylistResponse import (
    BasePlaylistForPlaylistResponse,
)
from core.responses.basePlaylistWithMediasResponse import (
    BasePlaylistWithMediasResponse,
)
from core.responses.basePlaylistWithoutMediasResponse import (
    BasePlaylistWithoutMediasResponse,
)
from core.responses.collectionPageResponse import CollectionPageResponse
from core.responses.queueResponse import QueueResponse, QueueResponseItem
from core.types.playlistMediaTypes import PlaylistResponseItem
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class Collection:
    @staticmethod
    async def song_ids_async(
        session: AsyncSession, public_id: str, user_id: int
    ) -> Result[list[str]]:
        return await CollectionAccess.song_ids_async(
            session=session, public_id=public_id, user_id=user_id
        )

    @staticmethod
    async def summary_async(
        session: AsyncSession, record: CollectionRecord
    ) -> BaseAlbumWithSongsResponse | BasePlaylistWithMediasResponse:
        return (await Collection.summaries_async(session=session, records=[record]))[0]

    @staticmethod
    async def summaries_async(
        session: AsyncSession, records: list[CollectionRecord]
    ) -> list[BaseAlbumWithSongsResponse | BasePlaylistWithMediasResponse]:
        """Build summaries with one image lookup for the entire collection batch."""
        image_ids: set[str] = set()
        for record in records:
            references = [record.data.get("image_public_id")]
            if record.media_type_key == 2:
                references.extend(
                    artist.get("image_public_id") for artist in record.data.get("artists", [])
                )
            else:
                owner = record.data.get("owner_info")
                if owner:
                    references.append(owner.get("image_public_id"))
            image_ids.update(image_id for image_id in references if image_id)
        image_urls = await Image.get_internal_image_urls_by_public_ids_async(
            session=session, public_ids=image_ids
        )
        return [Collection._summary(record=record, image_urls=image_urls) for record in records]

    @staticmethod
    def without_contents(
        summary: BaseAlbumWithSongsResponse | BasePlaylistWithMediasResponse,
    ) -> BaseAlbumWithoutSongsResponse | BasePlaylistWithoutMediasResponse:
        """Drop the unloaded children of a summary, for lists of mixed media."""
        model = (
            BasePlaylistWithoutMediasResponse
            if isinstance(summary, BasePlaylistWithMediasResponse)
            else BaseAlbumWithoutSongsResponse
        )
        return model(**{field: getattr(summary, field) for field in model.model_fields})

    @staticmethod
    def _summary(
        record: CollectionRecord, image_urls: dict[str, str]
    ) -> BaseAlbumWithSongsResponse | BasePlaylistWithMediasResponse:
        """Map preloaded metadata to a collection with unloaded children."""
        provider = providers.find_media_provider(provider_id=record.provider_id)
        data = record.data
        provider_url = str(data.get("provider_url") or "")
        common: dict[str, Any] = dict(
            provider=provider.get_name() if provider else "",
            publicId=record.public_id,
            url=f"/{'album' if record.media_type_key == 2 else 'playlist'}/{record.public_id}",
            providerUrl=provider_url,
            name=record.name,
            imageUrl=image_urls.get(data.get("image_public_id") or "", ""),
        )
        if record.media_type_key == 2:
            return BaseAlbumWithSongsResponse(
                **common,
                artists=[
                    BaseArtistResponse(
                        type="artist",
                        **{
                            **{key: value for key, value in a.items() if key != "type"},
                            "provider": common["provider"],
                            "imageUrl": image_urls.get(a.get("image_public_id") or "", ""),
                        },
                    )
                    for a in data.get("artists", [])
                ],
                releaseDate=str(data.get("release_date", "")),
                dominantColor=data.get("image_color") or "",
                songs=[],
                total=data.get("item_count", 0),
                hasMore=data.get("item_count", 0) > 0,
            )
        owner: dict[str, Any] = data.get("owner_info") or dict(
            provider=common["provider"],
            publicId="",
            url="",
            providerUrl="",
            name=str(data.get("owner", "")),
            dominantColor="",
            imageUrl="",
        )
        if owner.get("image_public_id"):
            owner = {**owner, "imageUrl": image_urls.get(owner["image_public_id"], "")}
        return BasePlaylistWithMediasResponse(
            **common,
            owner=BaseArtistResponse(**owner),
            description=data.get("description"),
            contributors=data.get("contributors", []),
            medias=[],
            total=data.get("item_count", 0),
            hasMore=data.get("item_count", 0) > 0,
        )

    @staticmethod
    async def hydrate_async(
        session: AsyncSession, records: list[CollectionRecord]
    ) -> Result[dict[str, Any]]:
        """Hydrate playable media from core in batches; nested collections stay unloaded."""
        result: dict[str, Any] = {}
        groups: defaultdict[tuple[int, int], list[str]] = defaultdict(list)
        collections: list[CollectionRecord] = []
        for record in records:
            if record.media_type_key in (2, 3):
                collections.append(record)
            else:
                groups[(record.provider_id, record.media_type_key)].append(record.public_id)
        summaries = await Collection.summaries_async(session=session, records=collections)
        for record, item in zip(collections, summaries):
            if isinstance(item, BasePlaylistWithMediasResponse):
                item = BasePlaylistForPlaylistResponse(
                    **item.model_dump(exclude={"owner", "contributors"}),
                    owner=item.owner.name,
                    contributors=item.contributors,
                    itemCount=record.data.get("item_count", 0),
                )
            result[record.public_id] = item
        builders = {
            4: CoreMedia.get_songs_async,
            5: CoreMedia.get_videos_async,
            6: CoreMedia.get_stations_async,
        }
        for (_, media_type), ids in groups.items():
            builder = builders.get(media_type)
            if builder is None:
                logger.error("Unsupported media type in collection")
                return Result(code=ResultCode.NOT_FOUND, message="Collection media unavailable")
            for start in range(0, len(ids), 200):
                response = await builder(session=session, public_ids=ids[start : start + 200])
                if response.is_not_ok():
                    logger.error(f"Collection hydration failed: {response.info()}")
                    return Result(code=response.code(), message=response.message())
                result.update({item.publicId: item for item in response.result()})
        return Result(code=ResultCode.OK, message="OK", result=result)

    @staticmethod
    async def metadata_async(
        session: AsyncSession, public_id: str, user_id: int
    ) -> Result[BaseAlbumWithSongsResponse | BasePlaylistWithMediasResponse]:
        """Get a collection's metadata without hydrating any descendants."""
        result = await CollectionAccess.records_async(
            session=session, public_ids=[public_id], user_id=user_id
        )
        if result.is_not_ok():
            logger.error(f"Collection metadata lookup failed: {result.info()}")
            return Result(code=result.code(), message=result.message())
        records = result.result()
        if not records or records[0].media_type_key not in (2, 3):
            logger.warning("Collection metadata not found")
            return Result(code=ResultCode.NOT_FOUND, message="Collection not found")
        return Result(
            code=ResultCode.OK,
            message="OK",
            result=await Collection.summary_async(session=session, record=records[0]),
        )

    @staticmethod
    async def page_async(
        session: AsyncSession,
        public_id: str,
        user_id: int,
        offset: int = 0,
        limit: int = 100,
        query: str = "",
    ) -> Result[CollectionPageResponse]:
        """Browse or search a collection while loading only the requested page."""
        root_result = await CollectionAccess.records_async(
            session=session, public_ids=[public_id], user_id=user_id
        )
        if root_result.is_not_ok():
            logger.error(f"Collection lookup failed: {root_result.info()}")
            return Result(code=root_result.code(), message=root_result.message())
        roots = root_result.result()
        if not roots or roots[0].media_type_key not in (2, 3):
            logger.warning("Collection not found or inaccessible")
            return Result(code=ResultCode.NOT_FOUND, message="Collection not found")
        root = roots[0]
        entries_result = await CollectionAccess.entries_async(
            session=session,
            parent_id=root.id,
            user_id=user_id,
            offset=offset,
            limit=limit,
            query=query,
        )
        if entries_result.is_not_ok():
            logger.error(f"Collection page failed: {entries_result.info()}")
            return Result(code=entries_result.code(), message=entries_result.message())
        entries, total = entries_result.result()
        ids_result = await CollectionAccess.public_ids_async(
            session=session, ids=list({e.media_id for e in entries})
        )
        if ids_result.is_not_ok():
            logger.error(f"Collection identifiers failed: {ids_result.info()}")
            return Result(code=ids_result.code(), message=ids_result.message())
        ids = ids_result.result()
        records_result = await CollectionAccess.records_async(
            session=session, public_ids=list(ids.values()), user_id=user_id
        )
        if records_result.is_not_ok():
            logger.error(f"Collection metadata failed: {records_result.info()}")
            return Result(code=records_result.code(), message=records_result.message())
        hydrated = await Collection.hydrate_async(session=session, records=records_result.result())
        if hydrated.is_not_ok():
            logger.error(f"Collection items failed: {hydrated.info()}")
            return Result(code=hydrated.code(), message=hydrated.message())
        items = hydrated.result()
        if any(ids.get(entry.media_id) not in items for entry in entries):
            logger.error("Provider omitted a collection page item")
            return Result(code=ResultCode.NOT_FOUND, message="Collection media unavailable")
        return await ContentRatings.enrich_async(
            session=session,
            response=CollectionPageResponse(
                collection=await Collection.summary_async(session=session, record=root),
                items=[
                    PlaylistResponseItem(
                        item=items[ids[e.media_id]],
                        addedAt=e.added_at,
                        expanded=e.expanded,
                    )
                    for e in entries
                    if ids.get(e.media_id) in items
                ],
                offset=offset,
                limit=limit,
                total=total,
                hasMore=offset + limit < total,
            ),
        )

    @staticmethod
    def queue_order(size: int, selected_index: int | None) -> tuple[dict[int, int], dict[int, int]]:
        """Build shuffled positions and the starting occurrence for each queue mode."""
        random_order = list(range(size))
        shuffle(random_order)
        if selected_index is not None:
            random_order.remove(selected_index)
            random_order.insert(0, selected_index)
        random_indexes = {index: position for position, index in enumerate(random_order)}
        start_by_queue_type = {
            QueueTypeEnum.SORTED.value: selected_index if selected_index is not None else 0,
            QueueTypeEnum.RANDOM.value: random_order[0],
        }
        return random_indexes, start_by_queue_type

    @staticmethod
    async def save_queue_async(
        session: AsyncSession,
        user_id: int,
        queue_items: list[QueueItem],
        start_by_queue_type: dict[int, int],
    ) -> Result[int]:
        return await CollectionAccess.save_queue_async(
            session=session,
            user_id=user_id,
            queue_items=queue_items,
            start_by_queue_type=start_by_queue_type,
        )

    @staticmethod
    async def queue_async(
        session: AsyncSession,
        public_id: str,
        user_id: int,
        start_public_id: str | None = None,
        persist: bool = True,
    ) -> Result[QueueResponse]:
        """Resolve the complete ordered graph and persist a queue, independent of UI pages."""
        if persist and user_id == 0:
            logger.warning("Anonymous queues cannot be persisted")
            return Result(code=ResultCode.VALIDATION_ERROR, message="Authentication required")
        root_result = await CollectionAccess.records_async(
            session=session, public_ids=[public_id], user_id=user_id
        )
        if root_result.is_not_ok():
            logger.error(f"Queue collection lookup failed: {root_result.info()}")
            return Result(code=root_result.code(), message=root_result.message())
        roots = root_result.result()
        if not roots or roots[0].media_type_key not in (2, 3):
            logger.warning("Queue collection not found")
            return Result(code=ResultCode.NOT_FOUND, message="Collection not found")
        root = roots[0]
        graph_result = await CollectionAccess.entries_async(
            session=session, parent_id=root.id, user_id=user_id, recursive=True
        )
        if graph_result.is_not_ok():
            logger.error(f"Queue traversal failed: {graph_result.info()}")
            return Result(code=graph_result.code(), message=graph_result.message())
        entries, _ = graph_result.result()
        children: defaultdict[int, list[CollectionEntry]] = defaultdict(list)
        for entry in entries:
            children[entry.parent_id].append(entry)
        for values in children.values():
            values.sort(key=lambda e: (e.position, e.media_id))
        ids_result = await CollectionAccess.public_ids_async(
            session=session, ids=list({e.media_id for e in entries})
        )
        if ids_result.is_not_ok():
            logger.error(f"Queue identifiers failed: {ids_result.info()}")
            return Result(code=ids_result.code(), message=ids_result.message())
        ids = ids_result.result()
        records_result = await CollectionAccess.records_async(
            session=session, public_ids=list(ids.values()), user_id=user_id
        )
        if records_result.is_not_ok():
            logger.error(f"Queue metadata failed: {records_result.info()}")
            return Result(code=records_result.code(), message=records_result.message())
        records = {r.id: r for r in records_result.result()}
        ordered: list[int] = []
        # Iterative DFS preserves repeated occurrences and avoids recursion limits.
        stack: list[tuple[int, frozenset[int]]] = [(root.id, frozenset())]
        while stack:
            media_id, ancestors = stack.pop()
            if media_id in ancestors:
                continue
            record = records.get(media_id, root if media_id == root.id else None)
            if record is None:
                continue
            if record.media_type_key in (4, 5):
                ordered.append(media_id)
            elif record.media_type_key in (2, 3):
                stack.extend(
                    (e.media_id, ancestors | {media_id}) for e in reversed(children[media_id])
                )
        if not ordered:
            logger.warning("Collection contains no queueable media")
            return Result(
                code=ResultCode.BAD_REQUEST,
                message="Collection contains no queueable media",
            )
        hydrated = await Collection.hydrate_async(
            session=session,
            records=[r for r in records.values() if r.media_type_key in (4, 5)],
        )
        if hydrated.is_not_ok():
            logger.error(f"Queue hydration failed: {hydrated.info()}")
            return Result(code=hydrated.code(), message=hydrated.message())
        medias = hydrated.result()
        if any(ids[media_id] not in medias for media_id in ordered):
            logger.error("Provider omitted a queue item")
            return Result(code=ResultCode.NOT_FOUND, message="Queue media unavailable")
        markers: defaultdict[int, set[int]] = defaultdict(set)
        section_starts: defaultdict[int, set[int]] = defaultdict(set)
        bookmark_names: dict[tuple[int, int | None], str | None] = {}
        if user_id:
            bookmarks = await BookmarkAccess.get_bookmark_timestamps_by_user_and_medias_async(
                session=session, user_id=user_id, media_ids=list(set(ordered))
            )
            if bookmarks.is_not_ok():
                logger.error(f"Queue bookmarks failed: {bookmarks.info()}")
                return Result(code=bookmarks.code(), message=bookmarks.message())
            names = await BookmarkAccess.get_queue_bookmark_names_async(
                session=session, user_id=user_id, media_ids=list(set(ordered))
            )
            if names.is_not_ok():
                logger.error(f"Queue bookmark names failed: {names.info()}")
                return Result(code=names.code(), message=names.message())
            for media_id, timestamp, description in names.result():
                if isfinite(timestamp) and 0 <= timestamp <= 2_147_483.647:
                    bookmark_names.setdefault(
                        (media_id, round(timestamp * 1000)), description or ""
                    )
            for bookmark_media_id, timestamp, mode_key in bookmarks.result():
                if not isfinite(timestamp) or not 0 <= timestamp <= 2_147_483.647:
                    continue
                timestamp_ms = round(timestamp * 1000)
                duration_ms = medias[ids[bookmark_media_id]].duration_ms
                if timestamp_ms <= 2_147_483_647 and (
                    duration_ms is None or timestamp_ms < duration_ms
                ):
                    markers[bookmark_media_id].add(timestamp_ms)
                    if mode_key == BookmarkModeEnum.NOTHING.value:
                        section_starts[bookmark_media_id].add(timestamp_ms)
        sections: list[tuple[int, int | None, int | None]] = []
        # The media the user picked plays whole; every other media is split at its
        # NOTHING bookmarks.
        whole_media_pending = start_public_id is not None
        for media_id in ordered:
            if whole_media_pending and ids[media_id] == start_public_id:
                whole_media_pending = False
                sections.append((media_id, None, None))
                continue
            timestamps = sorted(markers[media_id])
            if not section_starts[media_id]:
                sections.append((media_id, None, None))
            for index, timestamp in enumerate(timestamps):
                if timestamp not in section_starts[media_id]:
                    continue
                end = timestamps[index + 1] if index + 1 < len(timestamps) else None
                sections.append((media_id, timestamp, end))
        ordered = [media_id for media_id, _, _ in sections]
        start = (
            next(
                (i for i, media_id in enumerate(ordered) if ids[media_id] == start_public_id),
                None,
            )
            if start_public_id
            else 0
        )
        if start is None:
            logger.warning("Requested queue start is outside collection")
            return Result(
                code=ResultCode.BAD_REQUEST,
                message="Start media is not in the collection",
            )
        random_indexes, start_by_queue_type = Collection.queue_order(
            size=len(ordered), selected_index=start if start_public_id else None
        )
        queue_items = [
            QueueItem(
                media_id=media_id,
                queue_id=i,
                list_id=root.id,
                sorted_index=i,
                random_index=random_indexes[i],
                start_time_ms=start_ms,
                end_time_ms=end_ms,
            )
            for i, (media_id, start_ms, end_ms) in enumerate(sections)
        ]
        if not persist:
            return await ContentRatings.enrich_async(
                session=session,
                response=QueueResponse(
                    total=len(queue_items),
                    currentQueueMediaId=start,
                    queueType=QueueTypeEnum.SORTED,
                    queue=[
                        QueueResponseItem(
                            queueMediaId=i,
                            listPublicId=public_id,
                            media=medias[ids[media_id]],
                            sortedIndex=i,
                            randomIndex=random_indexes[i],
                            bookmarkName=bookmark_names.get(
                                (media_id, queue_items[i].start_time_ms)
                            ),
                            startTimeMs=queue_items[i].start_time_ms,
                            endTimeMs=queue_items[i].end_time_ms,
                        )
                        for i, media_id in enumerate(ordered)
                    ],
                ),
            )
        saved = await Collection.save_queue_async(
            session=session,
            user_id=user_id,
            queue_items=queue_items,
            start_by_queue_type=start_by_queue_type,
        )
        if saved.is_not_ok():
            logger.error(f"Queue save failed: {saved.info()}")
            return Result(code=saved.code(), message=saved.message())
        return await ContentRatings.enrich_async(
            session=session,
            response=QueueResponse(
                total=len(queue_items),
                currentQueueMediaId=start_by_queue_type[saved.result()],
                queueType=QueueTypeEnum(saved.result()),
                queue=[
                    QueueResponseItem(
                        queueMediaId=i,
                        listPublicId=public_id,
                        media=medias[ids[media_id]],
                        sortedIndex=i,
                        randomIndex=random_indexes[i],
                        bookmarkName=bookmark_names.get((media_id, queue_items[i].start_time_ms)),
                        startTimeMs=queue_items[i].start_time_ms,
                        endTimeMs=queue_items[i].end_time_ms,
                    )
                    for i, media_id in enumerate(ordered)
                ],
            ),
        )
