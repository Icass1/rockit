import asyncio
from logging import Logger
from typing import TypeVar

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.image import ImageRow
from core.access.db.ormModels.media import CoreMediaRow
from core.access.mediaAccess import MediaAccess
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.framework import providers
from core.framework.contentRating import ContentRatings
from core.framework.media.catalog import Catalog
from core.framework.models.media import MediaModel
from core.framework.provider.baseMediaProvider import BaseMediaProvider
from core.responses.audioBoundsResponse import AudioBoundsResponse
from core.responses.baseAlbumWithSongsResponse import BaseAlbumWithSongsResponse
from core.responses.baseArtistResponse import BaseArtistResponse
from core.responses.basePlaylistWithMediasResponse import (
    BasePlaylistWithMediasResponse,
)
from core.responses.basePlaylistWithoutMediasResponse import (
    BasePlaylistWithoutMediasResponse,
)
from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from core.responses.baseStationResponse import BaseStationResponse
from core.responses.baseVideoResponse import BaseVideoResponse
from core.responses.listeningHeatmapResponse import (
    ListeningHeatmapResponse,
    ListeningHeatmapSegment,
)
from core.responses.mediaResponse import MediaResponse
from core.responses.searchResponse import (
    BaseSearchResultsItem,
    SearchResultsResponse,
)
from logger import getLogger
from result import Result, ResultCode

# Measurement-only counter of provider search calls since process start,
# used to prove the discovery redesign does not add provider requests.
_module_search_call_count: int = 0


logger: Logger = getLogger(__name__)

TMedia = TypeVar("TMedia")


class Media:
    @staticmethod
    async def get_listening_heatmap_async(
        session: AsyncSession, user_id: int, public_id: str
    ) -> Result[ListeningHeatmapResponse]:
        """Count listens with a sweep of half-open original-clock intervals."""
        intervals = await MediaAccess.get_listening_intervals_async(
            session=session, user_id=user_id, public_id=public_id
        )
        if intervals.is_not_ok():
            logger.error(f"Error reading listening history. {intervals.info()}")
            return Result(code=intervals.code(), message=intervals.message())
        events: dict[int, int] = {}
        for start, end in intervals.result():
            start = max(0, start)
            if end <= start:
                continue
            events[start] = events.get(start, 0) + 1
            events[end] = events.get(end, 0) - 1
        segments: list[ListeningHeatmapSegment] = []
        count = 0
        previous = 0
        for position, change in sorted(events.items()):
            if position > previous and count > 0:
                if segments and segments[-1].endMs == previous and segments[-1].count == count:
                    segments[-1].endMs = position
                else:
                    segments.append(
                        ListeningHeatmapSegment(startMs=previous, endMs=position, count=count)
                    )
            count += change
            previous = position
        return Result(
            code=ResultCode.OK, message="OK", result=ListeningHeatmapResponse(segments=segments)
        )

    @staticmethod
    def _extract_first_async_result(
        a_result: Result[list[TMedia]],
        media_name: str,
    ) -> Result[TMedia]:
        """Extract the first element of a list result, or return NOT_FOUND if empty."""

        items = a_result.result()
        if not items:
            logger.error(f"No {media_name} returned by provider.")
            return Result(code=ResultCode.NOT_FOUND, message=f"{media_name} not found")
        return Result(code=ResultCode.OK, message="OK", result=items[0])

    @staticmethod
    async def get_medias_from_public_ids_async(
        session: AsyncSession,
        public_ids: list[str],
        media_type_keys: list[MediaTypeEnum] | None,
    ) -> Result[list[MediaModel]]:
        """Get multiple media items from the database by their public IDs."""

        a_result: Result[list[CoreMediaRow]] = await MediaAccess.get_medias_from_public_ids_async(
            session=session, public_ids=public_ids, media_type_keys=media_type_keys
        )

        if a_result.is_not_ok():
            logger.error(
                f"Error getting medias from database for public ids {public_ids}. {a_result.info()}"
            )
            return Result(code=a_result.code(), message=a_result.message())

        result: list[MediaModel] = [
            MediaModel(
                public_id=media.public_id,
                id=media.id,
                provider_id=media.provider_id,
            )
            for media in a_result.result()
        ]

        return Result(code=ResultCode.OK, message="OK", result=result)

    @staticmethod
    async def resolve_songs_from_public_ids_async(
        session: AsyncSession,
        public_ids: list[str],
    ) -> list[BaseSongWithAlbumResponse]:
        """Resolve songs in core batches while retaining requested order and duplicates."""
        fetched = await Catalog.summaries_async(
            session=session, public_ids=list(dict.fromkeys(public_ids))
        )
        if fetched.is_not_ok():
            logger.error("Core song resolution failed: %s", fetched.info())
            return []
        items = fetched.result()
        return [
            song
            for public_id in public_ids
            if isinstance(song := items.get(public_id), BaseSongWithAlbumResponse)
        ]

    @staticmethod
    async def get_media_from_public_id_async(
        session: AsyncSession,
        public_id: str,
        media_type_keys: list[MediaTypeEnum] | None,
    ) -> Result[MediaModel]:
        """Get a single media item from the database by its public ID."""

        a_result_media: Result[CoreMediaRow] = await MediaAccess.get_media_from_public_id_async(
            session=session, public_id=public_id, media_type_keys=media_type_keys
        )

        if a_result_media.is_not_ok():
            logger.error(
                f"Error getting media from database for public id {public_id}. "
                f"{a_result_media.info()}"
            )
            return Result(code=a_result_media.code(), message=a_result_media.message())

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=MediaModel(
                public_id=a_result_media.result().public_id,
                id=a_result_media.result().id,
                provider_id=a_result_media.result().provider_id,
            ),
        )

    @staticmethod
    async def get_audio_bounds_async(
        session: AsyncSession, public_id: str
    ) -> Result[AudioBoundsResponse]:
        """Dispatch optional boundary analysis without source-specific storage."""
        result = await MediaAccess.get_media_from_public_id_async(
            session=session, public_id=public_id, media_type_keys=[MediaTypeEnum.SONG]
        )
        if result.is_not_ok():
            logger.error(f"Could not resolve song. {result.info()}")
            return Result(code=result.code(), message=result.message())
        song = result.result()
        provider = providers.find_media_provider(provider_id=song.provider_id)
        if provider is None:
            logger.warning("Audio boundary provider unavailable")
            return Result(code=ResultCode.OK, message="OK", result=AudioBoundsResponse())
        return await provider.get_audio_bounds_async(session=session, media_id=song.id)

    @staticmethod
    async def get_song_async(
        session: AsyncSession, public_id: str
    ) -> Result[BaseSongWithAlbumResponse]:
        """Return basic song metadata from core without loading a provider."""
        fetched = await Catalog.summaries_async(session=session, public_ids=[public_id])
        if fetched.is_not_ok():
            logger.error("Core song lookup failed: %s", fetched.info())
            return Result[BaseSongWithAlbumResponse].from_result(fetched)
        item = fetched.result().get(public_id)
        if not isinstance(item, BaseSongWithAlbumResponse):
            logger.warning("Core song not found: %s", public_id)
            return Result(code=ResultCode.NOT_FOUND, message="Song not found")
        return Result[BaseSongWithAlbumResponse].ok(item)

    @staticmethod
    async def get_album_async(
        session: AsyncSession, public_id: str
    ) -> Result[BaseAlbumWithSongsResponse]:
        """Get an album by public_id, dispatching to the matched provider."""

        a_result_album: Result[CoreMediaRow] = await MediaAccess.get_media_from_public_id_async(
            session=session,
            public_id=public_id,
            media_type_keys=[MediaTypeEnum.ALBUM],
        )
        if a_result_album.is_not_ok():
            logger.error(
                f"Error getting album from database for public id {public_id}. "
                f"{a_result_album.info()}"
            )
            return Result(code=a_result_album.code(), message=a_result_album.message())

        album: CoreMediaRow = a_result_album.result()
        provider: BaseMediaProvider | None = providers.find_media_provider(
            provider_id=album.provider_id
        )
        if provider is None:
            logger.error(f"No provider found for provider_id {album.provider_id}.")
            return Result(code=ResultCode.NOT_FOUND, message="Provider not found for album")

        a_result: Result[list[BaseAlbumWithSongsResponse]] = await provider.get_albums_async(
            session=session, public_ids=[public_id]
        )
        if a_result.is_not_ok():
            logger.error(f"Provider error getting album. {a_result.info()}")
            return Result(code=a_result.code(), message=a_result.message())

        first = Media._extract_first_async_result(a_result=a_result, media_name="album")
        if first.is_not_ok():
            logger.warning("Album content unavailable: %s", first.info())
            return Result(code=first.code(), message=first.message())
        return await ContentRatings.enrich_async(session=session, response=first.result())

    @staticmethod
    async def get_artist_async(session: AsyncSession, public_id: str) -> Result[BaseArtistResponse]:
        """Return basic artist metadata from core without loading a provider."""
        fetched = await Catalog.summaries_async(session=session, public_ids=[public_id])
        if fetched.is_not_ok():
            logger.error("Core artist lookup failed: %s", fetched.info())
            return Result[BaseArtistResponse].from_result(fetched)
        item = fetched.result().get(public_id)
        if not isinstance(item, BaseArtistResponse):
            logger.warning("Core artist not found: %s", public_id)
            return Result(code=ResultCode.NOT_FOUND, message="Artist not found")
        return Result[BaseArtistResponse].ok(item)

    @staticmethod
    async def get_playlist_with_medias_async(
        session: AsyncSession, user_id: int, public_id: str
    ) -> Result[BasePlaylistWithMediasResponse]:
        """Get a playlist by public_id, dispatching to the matched provider."""

        a_result_playlist: Result[CoreMediaRow] = await MediaAccess.get_media_from_public_id_async(
            session=session,
            public_id=public_id,
            media_type_keys=[MediaTypeEnum.PLAYLIST],
        )
        if a_result_playlist.is_not_ok():
            logger.error(f"Error getting playlist from database. {a_result_playlist.info()}")
            return Result(code=a_result_playlist.code(), message=a_result_playlist.message())

        playlist: CoreMediaRow = a_result_playlist.result()
        provider: BaseMediaProvider | None = providers.find_media_provider(playlist.provider_id)
        if provider is None:
            logger.error(f"No provider found for provider_id {playlist.provider_id}.")
            return Result(code=ResultCode.NOT_FOUND, message="Provider not found for playlist")

        a_result: Result[
            list[BasePlaylistWithMediasResponse]
        ] = await provider.get_playlists_with_medias_async(
            session=session, user_id=user_id, public_ids=[public_id]
        )
        if a_result.is_not_ok():
            logger.error(f"Provider error getting playlist. {a_result.info()}")
            return Result(code=a_result.code(), message=a_result.message())

        first = Media._extract_first_async_result(a_result=a_result, media_name="playlist")
        if first.is_not_ok():
            logger.warning("Playlist content unavailable: %s", first.info())
            return Result(code=first.code(), message=first.message())
        return await ContentRatings.enrich_async(session=session, response=first.result())

    @staticmethod
    async def get_playlist_without_async(
        session: AsyncSession, user_id: int, public_id: str
    ) -> Result[BasePlaylistWithoutMediasResponse]:
        """Get a playlist by public_id, dispatching to the matched provider."""

        a_result_playlist: Result[CoreMediaRow] = await MediaAccess.get_media_from_public_id_async(
            session=session,
            public_id=public_id,
            media_type_keys=[MediaTypeEnum.PLAYLIST],
        )
        if a_result_playlist.is_not_ok():
            logger.error(f"Error getting playlist from database. {a_result_playlist.info()}")
            return Result(code=a_result_playlist.code(), message=a_result_playlist.message())

        playlist: CoreMediaRow = a_result_playlist.result()
        provider: BaseMediaProvider | None = providers.find_media_provider(playlist.provider_id)
        if provider is None:
            logger.error(f"No provider found for provider_id {playlist.provider_id}.")
            return Result(code=ResultCode.NOT_FOUND, message="Provider not found for playlist")

        a_result: Result[
            list[BasePlaylistWithoutMediasResponse]
        ] = await provider.get_playlists_without_medias_async(
            session=session, user_id=user_id, public_ids=[public_id]
        )
        if a_result.is_not_ok():
            logger.error(f"Provider error getting playlist. {a_result.info()}")
            return Result(code=a_result.code(), message=a_result.message())

        return Media._extract_first_async_result(a_result=a_result, media_name="playlist")

    @staticmethod
    def get_provider_search_call_count() -> int:
        """Number of provider searches performed since process start.

        Measurement only — used to show the discovery redesign renders without
        provider requests and downloads resolve in a single search.
        """

        return _module_search_call_count

    @staticmethod
    async def search_async(
        session: AsyncSession, query: str, include_sources: bool = False
    ) -> Result[SearchResultsResponse]:
        """Search all providers concurrently and aggregate results."""

        global _module_search_call_count
        _module_search_call_count += 1

        results: list[BaseSearchResultsItem] = []

        from core.framework.media.search import provider_search

        if len(query.strip()) < 2:
            return Result(
                code=ResultCode.OK,
                message="OK",
                result=SearchResultsResponse(results=[]),
            )
        search_results = await asyncio.gather(
            *[
                provider_search.search_async(provider_id=entry.id, query=query)
                for entry in provider_search.catalog().providers
            ]
        )
        for a_result in search_results:
            if a_result.is_not_ok():
                logger.error(f"Provider search error. {a_result.info()}")
                continue
            results.extend(a_result.result().results)

        if include_sources:
            return Result(
                code=ResultCode.OK, message="OK", result=SearchResultsResponse(results=results)
            )

        # Deduplicate: group by (type, name, artist names) — prefer downloaded items.
        seen: dict[tuple[str, str, tuple[str, ...]], BaseSearchResultsItem] = {}
        for item in results:
            artist_key: tuple[str, ...] = tuple(a.name.lower().strip() for a in item.artists)
            key: tuple[str, str, tuple[str, ...]] = (
                item.type,
                item.name.lower().strip(),
                artist_key,
            )

            existing = seen.get(key)
            if existing is None:
                seen[key] = item
            elif item.downloaded and not existing.downloaded:
                seen[key] = item
            elif item.type == "album" and item.publicId and not existing.publicId:
                seen[key] = item

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=SearchResultsResponse(results=list(seen.values())),
        )

    @staticmethod
    async def delete_media_file_async(session: AsyncSession, public_id: str) -> ResultCode:
        """Delete the media file for a media item so it can be downloaded again."""

        a_result_media: Result[CoreMediaRow] = await MediaAccess.get_media_from_public_id_async(
            session=session, public_id=public_id, media_type_keys=None
        )
        if a_result_media.is_not_ok():
            logger.error(
                f"Error getting media from database for public id {public_id}. "
                f"{a_result_media.info()}"
            )
            return ResultCode(code=a_result_media.code(), message=a_result_media.message())

        media: CoreMediaRow = a_result_media.result()
        provider: BaseMediaProvider | None = providers.find_media_provider(media.provider_id)
        if provider is None:
            logger.error(f"No provider found for provider_id {media.provider_id}.")
            return ResultCode(code=ResultCode.NOT_FOUND, message="Provider not found for media")

        a_result: ResultCode = await provider.delete_media_async(
            session=session, public_id=public_id
        )
        if a_result.is_not_ok():
            logger.error(f"Provider error deleting media. {a_result.info()}")
            return ResultCode(code=a_result.code(), message=a_result.message())

        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    async def get_frame_async(
        session: AsyncSession, public_id: str, timestamp_ms: float
    ) -> Result[bytes]:
        """Extract a single frame from a video at the given timestamp."""

        a_result_video: Result[CoreMediaRow] = await MediaAccess.get_media_from_public_id_async(
            session=session,
            public_id=public_id,
            media_type_keys=[MediaTypeEnum.VIDEO],
        )
        if a_result_video.is_not_ok():
            logger.error(
                f"Error getting video from database for public id {public_id}. "
                f"{a_result_video.info()}"
            )
            return Result(code=a_result_video.code(), message=a_result_video.message())

        video: CoreMediaRow = a_result_video.result()
        provider: BaseMediaProvider | None = providers.find_media_provider(video.provider_id)
        if provider is None:
            logger.error(f"No provider found for provider_id {video.provider_id}.")
            return Result(code=ResultCode.NOT_FOUND, message="Provider not found for video")

        a_result: Result[bytes] = await provider.get_frame_async(
            session=session, public_id=public_id, timestamp_ms=timestamp_ms
        )
        if a_result.is_not_ok():
            logger.error(f"Provider error getting video frame. {a_result.info()}")
            return Result(code=a_result.code(), message=a_result.message())

        return Result(code=ResultCode.OK, message="OK", result=a_result.result())

    @staticmethod
    async def get_image_async(session: AsyncSession, public_id: str) -> Result[ImageRow]:
        """Get an image by public_id."""

        a_result_image: Result[ImageRow] = await MediaAccess.get_image_from_public_id_async(
            session=session, public_id=public_id
        )
        if a_result_image.is_not_ok():
            logger.error(f"Error getting image from database. {a_result_image.info()}")
            return Result(code=a_result_image.code(), message=a_result_image.message())

        return Result(code=ResultCode.OK, message="OK", result=a_result_image.result())

    @staticmethod
    async def get_video_async(session: AsyncSession, public_id: str) -> Result[BaseVideoResponse]:
        """Return basic video metadata from core without loading a provider."""
        fetched = await Catalog.summaries_async(session=session, public_ids=[public_id])
        if fetched.is_not_ok():
            logger.error("Core video lookup failed: %s", fetched.info())
            return Result[BaseVideoResponse].from_result(fetched)
        item = fetched.result().get(public_id)
        if not isinstance(item, BaseVideoResponse):
            logger.warning("Core video not found: %s", public_id)
            return Result(code=ResultCode.NOT_FOUND, message="Video not found")
        return Result[BaseVideoResponse].ok(item)

    @staticmethod
    async def get_station_async(
        session: AsyncSession, public_id: str
    ) -> Result[BaseStationResponse]:
        """Return basic station metadata from core without loading a provider."""
        fetched = await Catalog.summaries_async(session=session, public_ids=[public_id])
        if fetched.is_not_ok():
            logger.error("Core station lookup failed: %s", fetched.info())
            return Result[BaseStationResponse].from_result(fetched)
        item = fetched.result().get(public_id)
        if not isinstance(item, BaseStationResponse):
            logger.warning("Core station not found: %s", public_id)
            return Result(code=ResultCode.NOT_FOUND, message="Station not found")
        return Result[BaseStationResponse].ok(item)

    @staticmethod
    async def get_media_async(
        session: AsyncSession, public_id: str, user_id: int = 0
    ) -> Result[MediaResponse]:
        """Return core metadata immediately; provider extras have a separate endpoint."""
        fetched = await Catalog.summaries_async(
            session=session, public_ids=[public_id], user_id=user_id
        )
        if fetched.is_not_ok():
            logger.error("Core media read failed: %s", fetched.info())
            return Result[MediaResponse].from_result(fetched)
        media = fetched.result().get(public_id)
        if media is None:
            logger.warning("Core media not found or inaccessible: %s", public_id)
            return Result(code=ResultCode.NOT_FOUND, message="Media not found")
        return Result[MediaResponse].ok(MediaResponse(media=media))
