from sqlalchemy.ext.asyncio import AsyncSession

from core.access.librarySearchAccess import LibrarySearchAccess
from core.enums.mediaTypeEnum import MEDIA_TYPE_NAMES, MediaTypeEnum, MediaTypeName
from core.framework.contentRating import ContentRatings
from core.framework.media.mediaBatch import MediaBatch
from core.models.librarySearch import LibrarySearchSort
from core.responses.baseArtistResponse import BaseArtistResponse
from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from core.responses.libraryMediaSearchResponse import LibraryMediaSearchResponse
from core.responses.librarySongSearchResponse import LibrarySongSearchResponse
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)

# What a library can hold; artists are never saved in one.
LIBRARY_MEDIA_TYPES: list[MediaTypeEnum] = [
    MediaTypeEnum.ALBUM,
    MediaTypeEnum.PLAYLIST,
    MediaTypeEnum.SONG,
    MediaTypeEnum.VIDEO,
    MediaTypeEnum.RADIO,
]


class LibrarySearch:
    @staticmethod
    async def medias_async(
        session: AsyncSession,
        user_id: int,
        query: str,
        media_type: MediaTypeName | None = None,
        offset: int = 0,
        limit: int = 50,
        sort: LibrarySearchSort = "relevance",
    ) -> Result[LibraryMediaSearchResponse]:
        """Search every media in the library, or one type, including inside collections."""
        found = await LibrarySearchAccess.medias_async(
            session=session,
            user_id=user_id,
            query=query,
            media_types=[
                candidate
                for candidate in LIBRARY_MEDIA_TYPES
                if media_type is None or MEDIA_TYPE_NAMES[candidate.value] == media_type
            ],
            offset=offset,
            limit=limit,
            sort=sort,
        )
        if found.is_not_ok():
            logger.error(f"Library search failed: {found.info()}")
            return Result(code=found.code(), message=found.message())
        records, total = found.result()
        hydrated = await MediaBatch.hydrate_async(
            session=session,
            user_id=user_id,
            types_by_id={record.public_id: record.media_type_key for record in records},
        )
        if hydrated.is_not_ok():
            logger.error(f"Library search hydration failed: {hydrated.info()}")
            return Result(code=hydrated.code(), message=hydrated.message())
        # Artists are never searched for here, so every record must be left after this.
        medias = [media for media in hydrated.result() if not isinstance(media, BaseArtistResponse)]
        if len(medias) != len(records):
            logger.error("Library search page could not be fully hydrated")
            return Result(code=ResultCode.GENERAL_ERROR, message="Media metadata unavailable")
        return await ContentRatings.enrich_async(
            session=session,
            response=LibraryMediaSearchResponse(
                medias=medias,
                total=total,
                offset=offset,
                limit=limit,
                hasMore=offset + len(records) < total,
            ),
        )

    @staticmethod
    async def songs_async(
        session: AsyncSession,
        user_id: int,
        query: str,
        offset: int = 0,
        limit: int = 50,
        sort: LibrarySearchSort = "relevance",
    ) -> Result[LibrarySongSearchResponse]:
        """The song-only search, kept for the installed mobile apps."""
        found = await LibrarySearch.medias_async(
            session=session,
            user_id=user_id,
            query=query,
            media_type="song",
            offset=offset,
            limit=limit,
            sort=sort,
        )
        if found.is_not_ok():
            logger.error(f"Library song search failed: {found.info()}")
            return Result(code=found.code(), message=found.message())
        page = found.result()
        return Result(
            code=ResultCode.OK,
            message="OK",
            result=LibrarySongSearchResponse(
                songs=[
                    media for media in page.medias if isinstance(media, BaseSongWithAlbumResponse)
                ],
                total=page.total,
                offset=page.offset,
                limit=page.limit,
                hasMore=page.hasMore,
            ),
        )
