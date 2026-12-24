from collections import defaultdict

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.collectionAccess import CollectionAccess
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.framework.media.collection import Collection
from core.framework.media.coreMedia import CoreMedia
from core.responses.baseAlbumWithoutSongsResponse import BaseAlbumWithoutSongsResponse
from core.responses.baseArtistResponse import BaseArtistResponse
from core.responses.basePlaylistWithoutMediasResponse import BasePlaylistWithoutMediasResponse
from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from core.responses.baseStationResponse import BaseStationResponse
from core.responses.baseVideoResponse import BaseVideoResponse
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)

type AnyMedia = (
    BaseAlbumWithoutSongsResponse
    | BaseArtistResponse
    | BasePlaylistWithoutMediasResponse
    | BaseSongWithAlbumResponse
    | BaseVideoResponse
    | BaseStationResponse
)


class MediaBatch:
    @staticmethod
    async def hydrate_async(
        session: AsyncSession, user_id: int, types_by_id: dict[str, int]
    ) -> Result[list[AnyMedia]]:
        """Build mixed media from core, one batch per type, in the order given.

        Collections come without their contents. Media the user cannot see is left out.
        """
        ids_by_type: defaultdict[int, list[str]] = defaultdict(list)
        for public_id, media_type_key in types_by_id.items():
            ids_by_type[media_type_key].append(public_id)
        medias: dict[str, AnyMedia] = {}

        collection_ids = (
            ids_by_type[MediaTypeEnum.ALBUM.value] + ids_by_type[MediaTypeEnum.PLAYLIST.value]
        )
        if collection_ids:
            collections = await CollectionAccess.records_async(
                session=session, public_ids=collection_ids, user_id=user_id
            )
            if collections.is_not_ok():
                logger.error(f"Collection batch failed: {collections.info()}")
                return Result(code=collections.code(), message=collections.message())
            for summary in await Collection.summaries_async(
                session=session, records=collections.result()
            ):
                medias[summary.publicId] = Collection.without_contents(summary=summary)

        builders = {
            MediaTypeEnum.SONG: CoreMedia.get_songs_async,
            MediaTypeEnum.VIDEO: CoreMedia.get_videos_async,
            MediaTypeEnum.RADIO: CoreMedia.get_stations_async,
            MediaTypeEnum.ARTIST: CoreMedia.get_artists_async,
        }
        for media_type, builder in builders.items():
            public_ids = ids_by_type[media_type.value]
            if not public_ids:
                continue
            response = await builder(session=session, public_ids=public_ids)
            if response.is_not_ok():
                logger.error(f"{media_type.name} batch failed: {response.info()}")
                return Result(code=response.code(), message=response.message())
            medias.update({media.publicId: media for media in response.result()})

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=[medias[public_id] for public_id in types_by_id if public_id in medias],
        )
