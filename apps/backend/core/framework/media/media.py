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
from core.responses.songListResponse import SongListResponse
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
        """Resolve song public_ids to full song responses, dispatching each
        one to its owning provider (batched per provider). Order follows
        public_ids; unresolvable ids are silently dropped."""

        if not public_ids:
            return []

        a_medias: Result[list[MediaModel]] = await Media.get_medias_from_public_ids_async(
            session=session,
            public_ids=list(dict.fromkeys(public_ids)),
            media_type_keys=[MediaTypeEnum.SONG],
        )
        if a_medias.is_not_ok():
            logger.error(f"Error resolving songs from public ids. {a_medias.info()}")
            return []
        if not a_medias.result():
            return []

        medias: list[MediaModel] = a_medias.result()
        pid_to_provider: dict[str, int] = {m.public_id: m.provider_id for m in medias}

        by_provider: dict[int, list[str]] = {}
        for pid in public_ids:
            pid_int = pid_to_provider.get(pid)
            if pid_int is not None:
                by_provider.setdefault(pid_int, []).append(pid)

        result_map: dict[str, BaseSongWithAlbumResponse] = {}
        for provider_id, pids in by_provider.items():
            provider: BaseMediaProvider | None = providers.find_media_provider(provider_id)
            local_only = provider is None
            if local_only:
                provider = providers.find_local_media_provider(provider_id=provider_id)
            if provider is None:
                logger.warning(f"No media provider found for provider_id {provider_id}")
                continue
            a_songs: Result[list[BaseSongWithAlbumResponse]] = (
                await provider.get_local_songs_async(session=session, public_ids=pids)
                if local_only
                else await provider.get_songs_async(session=session, public_ids=pids)
            )
            if a_songs.is_not_ok():
                logger.error(
                    f"Provider {provider_id} error resolving {len(pids)} songs: {a_songs.info()}"
                )
                continue
            for song in a_songs.result():
                result_map[song.publicId] = song

        songs = [result_map[pid] for pid in public_ids if pid in result_map]
        enriched = await ContentRatings.enrich_async(
            session=session, response=SongListResponse(songs=songs)
        )
        if enriched.is_not_ok():
            logger.warning("Could not enrich song content ratings: %s", enriched.info())
            return songs
        return enriched.result().songs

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
        """Get a song by public_id, dispatching to the matched provider."""

        a_result_song: Result[CoreMediaRow] = await MediaAccess.get_media_from_public_id_async(
            session=session,
            public_id=public_id,
            media_type_keys=[MediaTypeEnum.SONG],
        )
        if a_result_song.is_not_ok():
            logger.error(f"Error getting song from database. {a_result_song.info()}")
            return Result(code=a_result_song.code(), message=a_result_song.message())

        song: CoreMediaRow = a_result_song.result()
        provider: BaseMediaProvider | None = providers.find_media_provider(
            provider_id=song.provider_id
        )
        local_only = provider is None
        if local_only:
            provider = providers.find_local_media_provider(provider_id=song.provider_id)
        if provider is None:
            logger.error(f"No provider found for provider_id {song.provider_id}.")
            return Result(code=ResultCode.NOT_FOUND, message="Provider not found for song")

        a_result: Result[list[BaseSongWithAlbumResponse]] = (
            await provider.get_local_songs_async(session=session, public_ids=[public_id])
            if local_only
            else await provider.get_songs_async(session=session, public_ids=[public_id])
        )
        if a_result.is_not_ok():
            logger.error(f"Provider error getting song. {a_result.info()}")
            return Result(code=a_result.code(), message=a_result.message())

        first = Media._extract_first_async_result(a_result=a_result, media_name="song")
        if first.is_not_ok():
            return first
        return await ContentRatings.enrich_async(session=session, response=first.result())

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
        """Get an artist by public_id, dispatching to the matched provider."""

        a_result_artist: Result[CoreMediaRow] = await MediaAccess.get_media_from_public_id_async(
            session=session,
            public_id=public_id,
            media_type_keys=[MediaTypeEnum.ARTIST],
        )
        if a_result_artist.is_not_ok():
            logger.error(f"Error getting artist from database. {a_result_artist.info()}")
            return Result(code=a_result_artist.code(), message=a_result_artist.message())

        artist: CoreMediaRow = a_result_artist.result()
        provider: BaseMediaProvider | None = providers.find_media_provider(artist.provider_id)
        if provider is None:
            logger.error(f"No provider found for provider_id {artist.provider_id}.")
            return Result(code=ResultCode.NOT_FOUND, message="Provider not found for artist")

        a_result: Result[list[BaseArtistResponse]] = await provider.get_artists_async(
            session=session, public_ids=[public_id]
        )
        if a_result.is_not_ok():
            logger.error(f"Provider error getting artist. {a_result.info()}")
            return Result(code=a_result.code(), message=a_result.message())

        return Media._extract_first_async_result(a_result=a_result, media_name="artist")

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
        """Get a video by public_id, dispatching to the matched provider."""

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

        a_result: Result[list[BaseVideoResponse]] = await provider.get_videos_async(
            session=session, public_ids=[public_id]
        )
        if a_result.is_not_ok():
            logger.error(f"Provider error getting video. {a_result.info()}")
            return Result(code=a_result.code(), message=a_result.message())

        return Result(code=ResultCode.OK, message="OK", result=a_result.result()[0])

    @staticmethod
    async def get_station_async(
        session: AsyncSession, public_id: str
    ) -> Result[BaseStationResponse]:
        """Get a station by public_id, dispatching to the matched provider."""

        a_result_station: Result[CoreMediaRow] = await MediaAccess.get_media_from_public_id_async(
            session=session,
            public_id=public_id,
            media_type_keys=[MediaTypeEnum.RADIO],
        )
        if a_result_station.is_not_ok():
            logger.error(
                f"Error getting station from database for public id {public_id}. "
                f"{a_result_station.info()}"
            )
            return Result(code=a_result_station.code(), message=a_result_station.message())

        station: CoreMediaRow = a_result_station.result()
        provider: BaseMediaProvider | None = providers.find_media_provider(station.provider_id)
        if provider is None:
            logger.error(f"No provider found for provider_id {station.provider_id}.")
            return Result(code=ResultCode.NOT_FOUND, message="Provider not found for station")

        a_result: Result[list[BaseStationResponse]] = await provider.get_stations_async(
            session=session, public_ids=[public_id]
        )
        if a_result.is_not_ok():
            logger.error(f"Provider error getting station. {a_result.info()}")
            return Result(code=a_result.code(), message=a_result.message())

        return Result(code=ResultCode.OK, message="OK", result=a_result.result()[0])

    @staticmethod
    async def get_media_async(
        session: AsyncSession, public_id: str, user_id: int = 0
    ) -> Result[MediaResponse]:
        """
        Get a media item by public_id without specifying type. Returns song, album, artist,
        playlist, or video.
        """

        a_result_media: Result[CoreMediaRow] = await MediaAccess.get_media_from_public_id_async(
            session=session, public_id=public_id, media_type_keys=None
        )
        if a_result_media.is_not_ok():
            logger.error(
                f"Error getting media from database for public id {public_id}. "
                f"{a_result_media.info()}"
            )
            return Result(code=a_result_media.code(), message=a_result_media.message())

        media: CoreMediaRow = a_result_media.result()
        provider: BaseMediaProvider | None = providers.find_media_provider(media.provider_id)
        if provider is None:
            logger.error(f"No provider found for provider_id {media.provider_id}.")
            return Result(code=ResultCode.NOT_FOUND, message="Provider not found for media")

        media_type: MediaTypeEnum = MediaTypeEnum(media.media_type_key)

        if media_type == MediaTypeEnum.SONG:
            a_result = await provider.get_songs_async(session=session, public_ids=[public_id])
            if a_result.is_not_ok():
                return Result(code=a_result.code(), message=a_result.message())
            items = a_result.result()
            if not items:
                logger.warning("Provider returned no media for public id %s", public_id)
                return Result(code=ResultCode.NOT_FOUND, message="Media not found")
            return await ContentRatings.enrich_async(
                session=session, response=MediaResponse(media=items[0])
            )

        elif media_type in (MediaTypeEnum.ALBUM, MediaTypeEnum.PLAYLIST):
            from core.framework.media.collection import Collection

            collection = await Collection.metadata_async(
                session=session, public_id=public_id, user_id=user_id
            )
            if collection.is_not_ok():
                logger.error(f"Error getting collection metadata. {collection.info()}")
                return Result(code=collection.code(), message=collection.message())
            return Result(
                code=ResultCode.OK,
                message="OK",
                result=MediaResponse(media=collection.result()),
            )

        elif media_type == MediaTypeEnum.ARTIST:
            a_result = await provider.get_artists_async(session=session, public_ids=[public_id])
            if a_result.is_not_ok():
                return Result(code=a_result.code(), message=a_result.message())
            items = a_result.result()
            if not items:
                logger.warning("Provider returned no media for public id %s", public_id)
                return Result(code=ResultCode.NOT_FOUND, message="Media not found")
            return await ContentRatings.enrich_async(
                session=session, response=MediaResponse(media=items[0])
            )

        elif media_type == MediaTypeEnum.VIDEO:
            a_result = await provider.get_videos_async(session=session, public_ids=[public_id])
            if a_result.is_not_ok():
                return Result(code=a_result.code(), message=a_result.message())
            items = a_result.result()
            if not items:
                logger.warning("Provider returned no media for public id %s", public_id)
                return Result(code=ResultCode.NOT_FOUND, message="Media not found")
            return await ContentRatings.enrich_async(
                session=session, response=MediaResponse(media=items[0])
            )

        elif media_type == MediaTypeEnum.RADIO:
            a_result = await provider.get_stations_async(session=session, public_ids=[public_id])
            if a_result.is_not_ok():
                return Result(code=a_result.code(), message=a_result.message())
            items = a_result.result()
            if not items:
                logger.warning("Provider returned no media for public id %s", public_id)
                return Result(code=ResultCode.NOT_FOUND, message="Media not found")
            return await ContentRatings.enrich_async(
                session=session, response=MediaResponse(media=items[0])
            )

        logger.error(f"Unknown media type: {media_type}")
        return Result(code=ResultCode.NOT_FOUND, message="Unknown media type")
