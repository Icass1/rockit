"""Build the rows of the synced tables from core, in batches."""

from collections import defaultdict
from collections.abc import Sequence
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.collectionAccess import CollectionAccess
from core.access.syncAccess import SyncAccess, SyncLibraryRecord, SyncMediaRef
from core.enums.mediaTypeEnum import MEDIA_TYPE_NAMES, MediaTypeEnum
from core.framework.media.collection import Collection
from core.framework.media.coreMedia import CoreMedia
from core.responses.baseAlbumWithoutSongsResponse import BaseAlbumWithoutSongsResponse
from core.responses.basePlaylistWithMediasResponse import BasePlaylistWithMediasResponse
from core.responses.basePlaylistWithoutMediasResponse import (
    BasePlaylistWithoutMediasResponse,
)
from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from core.responses.baseStationResponse import BaseStationResponse
from core.responses.baseVideoResponse import BaseVideoResponse
from core.responses.sync.syncServerMessages import SyncRowOp
from core.types.sync.syncRows import (
    SyncCollectionEntry,
    SyncCollectionRow,
    SyncLibraryRow,
)
from logger import getLogger
from result import Result

logger = getLogger(__name__)

LIBRARY_TABLE = "library"
COLLECTIONS_TABLE = "collections"
MEDIA_TABLE = "media"
ALBUMS_TABLE = "albums"
ARTISTS_TABLE = "artists"

COLLECTION_TYPES: frozenset[int] = frozenset(
    (MediaTypeEnum.ALBUM.value, MediaTypeEnum.PLAYLIST.value)
)
PLAYABLE_TYPES: frozenset[int] = frozenset(
    (MediaTypeEnum.SONG.value, MediaTypeEnum.VIDEO.value, MediaTypeEnum.RADIO.value)
)

_Playable = BaseSongWithAlbumResponse | BaseVideoResponse | BaseStationResponse


def split_playable(data: dict[str, Any], catalog: dict[tuple[str, str], dict[str, Any]]) -> None:
    """Turn a dumped song or video into its ``media`` row value, in place.

    Its album and artists become ids, and their own rows go into ``catalog``,
    keyed by table and public id, so a batch sends each of them once. Stations
    have neither and stay as they are.
    """
    kind = data.get("type")
    if kind not in ("song", "video"):
        return
    data["artistPublicIds"] = _take_artists(data, catalog)
    if kind == "song":
        album: dict[str, Any] = data.pop("album")
        album_id: str = album["publicId"]
        if album_id:
            album["artistPublicIds"] = _take_artists(album, catalog)
            catalog[(ALBUMS_TABLE, album_id)] = album
            data["albumPublicId"] = album_id
        else:
            # A song without an album, such as a single upload.
            data["albumPublicId"] = None


def _take_artists(
    data: dict[str, Any], catalog: dict[tuple[str, str], dict[str, Any]]
) -> list[str]:
    artists: list[dict[str, Any]] = data.pop("artists")
    for artist in artists:
        catalog[(ARTISTS_TABLE, artist["publicId"])] = artist
    return [artist["publicId"] for artist in artists]


def table_of(media_type_key: int) -> str | None:
    """Return the synced table a media type belongs to, if any."""
    if media_type_key in COLLECTION_TYPES:
        return COLLECTIONS_TABLE
    if media_type_key in PLAYABLE_TYPES:
        return MEDIA_TABLE
    return None


class SyncRows:
    @staticmethod
    def library_op(record: SyncLibraryRecord) -> SyncRowOp:
        """Return the library row of one library entry."""
        return SyncRowOp(
            table=LIBRARY_TABLE,
            key=record.media.public_id,
            value=SyncLibraryRow(
                publicId=record.media.public_id,
                type=MEDIA_TYPE_NAMES[record.media.media_type_key],
                addedAt=record.added_at,
            ).model_dump(mode="json"),
        )

    @staticmethod
    async def entity_ops_async(
        session: AsyncSession,
        user_id: int,
        refs: Sequence[SyncMediaRef],
        sent: set[tuple[str, str]] | None = None,
    ) -> Result[list[SyncRowOp]]:
        """Build the rows of the given media; media the user cannot see are deleted.

        Songs and videos come with the ``albums`` and ``artists`` rows they point
        at. A bootstrap passes ``sent``, the album and artist rows earlier batches
        built, so each goes out once.
        """
        collections = [ref for ref in refs if ref.media_type_key in COLLECTION_TYPES]
        playable = [ref for ref in refs if ref.media_type_key in PLAYABLE_TYPES]
        ops: list[SyncRowOp] = []
        if collections:
            collection_ops = await SyncRows._collection_ops_async(
                session=session, user_id=user_id, refs=collections
            )
            if collection_ops.is_not_ok():
                logger.error(f"Could not build collection rows. {collection_ops.info()}")
                return Result[list[SyncRowOp]].from_result(collection_ops)
            ops.extend(collection_ops.result())
        if playable:
            media_ops = await SyncRows._media_ops_async(session=session, refs=playable, sent=sent)
            if media_ops.is_not_ok():
                logger.error(f"Could not build media rows. {media_ops.info()}")
                return Result[list[SyncRowOp]].from_result(media_ops)
            ops.extend(media_ops.result())
        return Result[list[SyncRowOp]].ok(ops)

    @staticmethod
    async def _collection_ops_async(
        session: AsyncSession, user_id: int, refs: list[SyncMediaRef]
    ) -> Result[list[SyncRowOp]]:
        records_result = await CollectionAccess.records_async(
            session=session, public_ids=[ref.public_id for ref in refs], user_id=user_id
        )
        if records_result.is_not_ok():
            logger.error(f"Could not read collections. {records_result.info()}")
            return Result[list[SyncRowOp]].from_result(records_result)
        records = [r for r in records_result.result() if r.media_type_key in COLLECTION_TYPES]
        edges_result = await SyncAccess.edges_async(
            session=session, user_id=user_id, parent_ids=[record.id for record in records]
        )
        if edges_result.is_not_ok():
            logger.error(f"Could not read collection entries. {edges_result.info()}")
            return Result[list[SyncRowOp]].from_result(edges_result)
        entries: defaultdict[int, list[SyncCollectionEntry]] = defaultdict(list)
        for edge in edges_result.result():
            entries[edge.parent_id].append(
                SyncCollectionEntry(
                    publicId=edge.child.public_id,
                    type=MEDIA_TYPE_NAMES[edge.child.media_type_key],
                    addedAt=edge.added_at,
                )
            )
        summaries = await Collection.summaries_async(session=session, records=records)
        ops: list[SyncRowOp] = []
        for record, summary in zip(records, summaries):
            if isinstance(summary, BasePlaylistWithMediasResponse):
                flat: BaseAlbumWithoutSongsResponse | BasePlaylistWithoutMediasResponse = (
                    BasePlaylistWithoutMediasResponse(
                        **{
                            field: getattr(summary, field)
                            for field in BasePlaylistWithoutMediasResponse.model_fields
                        }
                    )
                )
            else:
                flat = BaseAlbumWithoutSongsResponse(
                    **{
                        field: getattr(summary, field)
                        for field in BaseAlbumWithoutSongsResponse.model_fields
                    }
                )
            ops.append(
                SyncRowOp(
                    table=COLLECTIONS_TABLE,
                    key=record.public_id,
                    value=SyncCollectionRow(
                        publicId=record.public_id,
                        summary=flat,
                        entries=entries[record.id],
                    ).model_dump(mode="json"),
                )
            )
        found = {record.public_id for record in records}
        ops.extend(
            SyncRowOp(table=COLLECTIONS_TABLE, key=ref.public_id, value=None)
            for ref in refs
            if ref.public_id not in found
        )
        return Result[list[SyncRowOp]].ok(ops)

    @staticmethod
    async def _read_media_async(
        session: AsyncSession, media_type_key: int, public_ids: list[str]
    ) -> Result[list[_Playable]]:
        """Read playable media of one type through the core builders."""
        items: list[_Playable] = []
        if media_type_key == MediaTypeEnum.SONG.value:
            songs = await CoreMedia.get_songs_async(session=session, public_ids=public_ids)
            if songs.is_not_ok():
                logger.error(f"Could not read songs. {songs.info()}")
                return Result[list[_Playable]].from_result(songs)
            items.extend(songs.result())
        elif media_type_key == MediaTypeEnum.VIDEO.value:
            videos = await CoreMedia.get_videos_async(session=session, public_ids=public_ids)
            if videos.is_not_ok():
                logger.error(f"Could not read videos. {videos.info()}")
                return Result[list[_Playable]].from_result(videos)
            items.extend(videos.result())
        else:
            stations = await CoreMedia.get_stations_async(session=session, public_ids=public_ids)
            if stations.is_not_ok():
                logger.error(f"Could not read stations. {stations.info()}")
                return Result[list[_Playable]].from_result(stations)
            items.extend(stations.result())
        return Result[list[_Playable]].ok(items)

    @staticmethod
    async def _media_ops_async(
        session: AsyncSession, refs: list[SyncMediaRef], sent: set[tuple[str, str]] | None
    ) -> Result[list[SyncRowOp]]:
        by_type: defaultdict[int, list[str]] = defaultdict(list)
        for ref in refs:
            by_type[ref.media_type_key].append(ref.public_id)
        media_ops: list[SyncRowOp] = []
        catalog: dict[tuple[str, str], dict[str, Any]] = {}
        found: set[str] = set()
        for media_type_key, public_ids in by_type.items():
            built = await SyncRows._read_media_async(
                session=session, media_type_key=media_type_key, public_ids=public_ids
            )
            if built.is_not_ok():
                logger.error(f"Could not read media of type {media_type_key}. {built.info()}")
                return Result[list[SyncRowOp]].from_result(built)
            for item in built.result():
                public_id = item.publicId
                found.add(public_id)
                data = item.model_dump(mode="json")
                split_playable(data=data, catalog=catalog)
                media_ops.append(
                    SyncRowOp(
                        table=MEDIA_TABLE,
                        key=public_id,
                        # Same shape as SyncMediaRow, without validating the media again.
                        value={"publicId": public_id, "media": data},
                    )
                )
        if sent is not None:
            catalog = {key: value for key, value in catalog.items() if key not in sent}
            sent.update(catalog)
        # Artists and albums first, then the media pointing at them.
        ops = [
            SyncRowOp(table=table, key=key, value=value)
            for (table, key), value in sorted(
                catalog.items(), key=lambda item: item[0][0] != ARTISTS_TABLE
            )
        ]
        ops.extend(media_ops)
        ops.extend(
            SyncRowOp(table=MEDIA_TABLE, key=ref.public_id, value=None)
            for ref in refs
            if ref.public_id not in found
        )
        return Result[list[SyncRowOp]].ok(ops)
