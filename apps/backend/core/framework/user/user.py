import math
from collections import defaultdict
from datetime import datetime
from typing import Literal

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.bookmarkAccess import BookmarkAccess
from core.access.coreSongAccess import CoreSongAccess
from core.access.db.ormModels.language import LanguageRow
from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.provider import ProviderRow
from core.access.db.ormModels.user import UserRow
from core.access.db.ormModels.user_library_media import UserLibraryMediaRow
from core.access.db.ormModels.user_liked_media import UserLikedMediaRow
from core.access.db.ormModels.user_media_clicked import UserMediaClickedRow
from core.access.db.ormModels.user_media_listen_interval import (
    UserMediaListenIntervalRow,
)
from core.access.db.ormModels.user_media_listened import UserMediaListenedRow
from core.access.db.ormModels.user_queue import UserQueueRow
from core.access.db.ormModels.user_seeks import UserSeeksRow
from core.access.db.ormModels.user_skipped_media import UserSkippedMediaRow
from core.access.languageAccess import LanguageAccess
from core.access.libraryFolderAccess import LibraryFolderAccess
from core.access.mediaAccess import MediaAccess
from core.access.userAccess import UserAccess
from core.access.userLikedMediaAccess import UserLikedMediaAccess
from core.access.userQueueAccess import UserQueueAccess
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.enums.queueTypeEnum import QueueTypeEnum
from core.enums.skipDirectionEnum import SkipDirectionEnum
from core.framework.contentRating import ContentRatings
from core.framework.media.coreMedia import CoreMedia
from core.framework.models.queue import QueueItem
from core.framework.websocket.sendToUser import SendToUser
from core.models.libraryPreferences import LibraryFilter, LibrarySort, LibraryView
from core.models.queueTimeBounds import QueueTimeBounds
from core.models.themePreference import ThemePreference
from core.responses.baseAlbumWithoutSongsResponse import BaseAlbumWithoutSongsResponse
from core.responses.basePlaylistWithMediasResponse import BasePlaylistWithMediasResponse
from core.responses.basePlaylistWithoutMediasResponse import BasePlaylistWithoutMediasResponse
from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from core.responses.baseStationResponse import BaseStationResponse
from core.responses.baseVideoResponse import BaseVideoResponse
from core.responses.libraryMediaAddedMessage import LibraryMediaAddedMessage
from core.responses.libraryMediaRemovedMessage import LibraryMediaRemovedMessage
from core.responses.queueResponse import QueueResponse, QueueResponseItem
from core.types.libraryMediaTypes import LibraryMediaItem, LibraryResponseItem
from core.utils.timeIt import time_it
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class User:
    @staticmethod
    async def get_user_queue_async(
        session: AsyncSession,
        user_id: int,
        offset: int | None = None,
        limit: int = 50,
        queue_type_override: QueueTypeEnum | None = None,
    ) -> Result[QueueResponse]:
        """Get one page of the user's queue, centered around current playback initially."""

        a_result_user: Result[UserRow] = await UserAccess.get_user_from_id(
            session=session, user_id=user_id
        )
        if a_result_user.is_not_ok():
            logger.error(f"Error getting user. {a_result_user.info()}")
            return Result(code=a_result_user.code(), message=a_result_user.message())

        user: UserRow = a_result_user.result()
        current_queue_id: int | None = user.current_queue_id

        queue_type = queue_type_override or QueueTypeEnum(user.queue_type_key)
        a_result_queue: Result[
            tuple[list[UserQueueRow], int, int]
        ] = await UserQueueAccess.get_user_queue_page_async(
            session=session,
            user_id=user_id,
            queue_type=queue_type,
            current_queue_id=current_queue_id,
            offset=offset,
            limit=limit,
        )
        if a_result_queue.is_not_ok():
            logger.error(f"Error getting user queue. {a_result_queue.info()}")
            return Result(code=a_result_queue.code(), message=a_result_queue.message())

        queue_items, total, page_offset = a_result_queue.result()

        bookmark_names: dict[tuple[int, int | None], str | None] = {}
        bounded_media_ids = list(
            {item.media_id for item in queue_items if item.start_time_ms is not None}
        )
        if bounded_media_ids:
            bookmarks = await BookmarkAccess.get_queue_bookmark_names_async(
                session=session, user_id=user_id, media_ids=bounded_media_ids
            )
            if bookmarks.is_not_ok():
                logger.error(f"Error loading queue bookmarks. {bookmarks.info()}")
                return Result(code=bookmarks.code(), message=bookmarks.message())
            for media_id, timestamp, description in bookmarks.result():
                if math.isfinite(timestamp) and 0 <= timestamp <= 2_147_483.647:
                    bookmark_names.setdefault(
                        (media_id, round(timestamp * 1000)), description or ""
                    )

        # Queue rows already include their media records. Resolve list IDs once,
        # then build the media from core instead of running the full
        # collection visibility/summary pipeline over every queued track.
        list_ids = list(
            {item.list_media_id for item in queue_items if item.list_media_id is not None}
        )
        public_ids: dict[int, str] = {}
        if list_ids:
            from core.access.collectionAccess import CollectionAccess

            identifiers = await CollectionAccess.public_ids_async(session=session, ids=list_ids)
            if identifiers.is_not_ok():
                logger.error(f"Error resolving queue list identifiers. {identifiers.info()}")
                return Result(code=identifiers.code(), message=identifiers.message())
            public_ids = identifiers.result()

        ids_by_type: defaultdict[int, set[str]] = defaultdict(set)
        for item in queue_items:
            ids_by_type[item.media.media_type_key].add(item.media.public_id)

        medias: dict[str, BaseSongWithAlbumResponse | BaseVideoResponse | BaseStationResponse] = {}
        # Keep parameter lists safely below PostgreSQL's bind limit.
        for start in range(0, max((len(ids) for ids in ids_by_type.values()), default=0), 5000):
            songs = await CoreMedia.get_songs_async(
                session=session,
                public_ids=sorted(ids_by_type[MediaTypeEnum.SONG.value])[start : start + 5000],
            )
            videos = await CoreMedia.get_videos_async(
                session=session,
                public_ids=sorted(ids_by_type[MediaTypeEnum.VIDEO.value])[start : start + 5000],
            )
            stations = await CoreMedia.get_stations_async(
                session=session,
                public_ids=sorted(ids_by_type[MediaTypeEnum.RADIO.value])[start : start + 5000],
            )
            for response in (songs, videos, stations):
                if response.is_not_ok():
                    logger.error(f"Error hydrating queue media. {response.info()}")
                    return Result(code=response.code(), message=response.message())
            medias.update({media.publicId: media for media in songs.result()})
            medias.update({media.publicId: media for media in videos.result()})
            medias.update({media.publicId: media for media in stations.result()})

        return await ContentRatings.enrich_async(
            session=session,
            response=QueueResponse(
                currentQueueMediaId=current_queue_id,
                queueType=queue_type,
                offset=page_offset,
                total=total,
                queue=[
                    QueueResponseItem(
                        queueMediaId=item.queue_id,
                        listPublicId=(
                            public_ids.get(item.list_media_id)
                            if item.list_media_id is not None
                            else None
                        ),
                        media=medias[item.media.public_id],
                        sortedIndex=item.sorted_index,
                        randomIndex=item.random_index,
                        bookmarkName=bookmark_names.get((item.media_id, item.start_time_ms)),
                        startTimeMs=item.start_time_ms,
                        endTimeMs=item.end_time_ms,
                    )
                    for item in queue_items
                    if item.media.public_id in medias
                ],
            ),
        )

    @staticmethod
    @time_it
    async def get_user_library_medias(
        session: AsyncSession, user_id: int
    ) -> Result[list[LibraryMediaItem]]:
        """Get all media in user's library, built from core."""
        from core.access.collectionAccess import CollectionAccess
        from core.framework.media.collection import Collection

        a_result_medias: Result[
            list[tuple[UserLibraryMediaRow, CoreMediaRow, ProviderRow]]
        ] = await UserAccess.get_user_library_medias(session=session, user_id=user_id)
        if a_result_medias.is_not_ok():
            logger.error(f"Error getting user media. {a_result_medias.info()}")
            return Result(code=a_result_medias.code(), message=a_result_medias.message())

        items = a_result_medias.result()
        date_map: dict[str, datetime] = {media.public_id: um.date_added for um, media, _ in items}
        media_folders = await LibraryFolderAccess.get_media_folders_async(
            session=session, user_id=user_id
        )
        if media_folders.is_not_ok():
            logger.error(f"Error getting library media folders. {media_folders.info()}")
            return Result(code=media_folders.code(), message=media_folders.message())
        folder_map = {
            media.public_id: media_folders.result().get(media.id) for _, media, _ in items
        }
        by_type: dict[int, list[str]] = defaultdict(list)
        for _, media, _ in items:
            by_type[media.media_type_key].append(media.public_id)

        library_medias: list[LibraryMediaItem] = []

        def add(
            item: BaseAlbumWithoutSongsResponse
            | BasePlaylistWithoutMediasResponse
            | BaseSongWithAlbumResponse
            | BaseVideoResponse
            | BaseStationResponse,
        ) -> None:
            library_medias.append(
                LibraryResponseItem(
                    item=item,
                    addedAt=date_map[item.publicId],
                    folderPublicId=folder_map[item.publicId],
                )
            )

        collection_ids = by_type[MediaTypeEnum.ALBUM.value] + by_type[MediaTypeEnum.PLAYLIST.value]
        if collection_ids:
            records = await CollectionAccess.records_async(
                session=session, public_ids=collection_ids, user_id=user_id
            )
            if records.is_not_ok():
                logger.error(f"Error getting library collections. {records.info()}")
            else:
                for summary in await Collection.summaries_async(
                    session=session, records=records.result()
                ):
                    if isinstance(summary, BasePlaylistWithMediasResponse):
                        add(
                            BasePlaylistWithoutMediasResponse(
                                **{
                                    field: getattr(summary, field)
                                    for field in BasePlaylistWithoutMediasResponse.model_fields
                                }
                            )
                        )
                    else:
                        add(
                            BaseAlbumWithoutSongsResponse(
                                **{
                                    field: getattr(summary, field)
                                    for field in BaseAlbumWithoutSongsResponse.model_fields
                                }
                            )
                        )

        songs = await CoreMedia.get_songs_async(
            session=session, public_ids=by_type[MediaTypeEnum.SONG.value]
        )
        videos = await CoreMedia.get_videos_async(
            session=session, public_ids=by_type[MediaTypeEnum.VIDEO.value]
        )
        stations = await CoreMedia.get_stations_async(
            session=session, public_ids=by_type[MediaTypeEnum.RADIO.value]
        )
        for name, result in (("songs", songs), ("videos", videos), ("stations", stations)):
            if result.is_not_ok():
                logger.error(f"Error getting library {name}. {result.info()}")
                continue
            for item in result.result():
                add(item)

        return Result(code=ResultCode.OK, message="OK", result=library_medias)

    @staticmethod
    async def add_medias_to_library_async(
        session: AsyncSession, user_id: int, public_ids: list[str]
    ) -> Result[bool]:
        """Save download roots (including whole playlists) with bounded DB queries."""
        found = await MediaAccess.get_medias_from_public_ids_async(
            session=session, public_ids=public_ids, media_type_keys=None
        )
        if found.is_not_ok():
            logger.error(f"Error resolving library media. {found.info()}")
            return Result(code=found.code(), message=found.message())
        medias = found.result()
        if len({media.public_id for media in medias}) != len(set(public_ids)):
            logger.warning("Some requested library media were not found")
            return Result(code=ResultCode.NOT_FOUND, message="Media not found")
        saved = await UserAccess.add_user_library_medias_async(
            session=session, user_id=user_id, media_ids=[media.id for media in medias]
        )
        if saved.is_not_ok():
            logger.error(f"Error saving library media. {saved.info()}")
            return Result(code=saved.code(), message=saved.message())
        for media in medias:
            await SendToUser.send_to_user(
                user_id=user_id,
                message=LibraryMediaAddedMessage(publicId=media.public_id),
            )
        return Result(code=ResultCode.OK, message="OK", result=True)

    @staticmethod
    async def add_media_to_library(
        session: AsyncSession, user_id: int, media_public_id: str
    ) -> Result[UserLibraryMediaRow]:
        """Add any media to user's library by public_id."""

        a_result_media: Result[CoreMediaRow] = await MediaAccess.get_media_from_public_id_async(
            session=session,
            public_id=media_public_id,
            media_type_keys=None,
        )
        if a_result_media.is_not_ok():
            logger.error(f"Error getting media. {a_result_media.info()}")
            return Result(code=a_result_media.code(), message=a_result_media.message())

        a_result_user_media: Result[UserLibraryMediaRow] = await UserAccess.add_user_library_media(
            session=session, user_id=user_id, media_id=a_result_media.result().id
        )
        if a_result_user_media.is_not_ok():
            logger.error(f"Error adding media to library. {a_result_user_media.info()}")
            return Result(code=a_result_user_media.code(), message=a_result_user_media.message())

        await SendToUser.send_to_user(
            user_id=user_id,
            message=LibraryMediaAddedMessage(publicId=media_public_id),
        )

        return Result(code=ResultCode.OK, message="OK", result=a_result_user_media.result())

    @staticmethod
    async def remove_media_from_library(
        session: AsyncSession, user_id: int, media_public_id: str
    ) -> Result[bool]:
        """Remove media from user's library by public_id."""

        a_result_media: Result[CoreMediaRow] = await MediaAccess.get_media_from_public_id_async(
            session=session,
            public_id=media_public_id,
            media_type_keys=None,
        )
        if a_result_media.is_not_ok():
            logger.error(f"Error getting media. {a_result_media.info()}")
            return Result(code=a_result_media.code(), message=a_result_media.message())

        a_result_removed: Result[bool] = await UserAccess.remove_user_library_media(
            session=session, user_id=user_id, media_id=a_result_media.result().id
        )
        if a_result_removed.is_not_ok():
            logger.error(f"Error removing media from library. {a_result_removed.info()}")
            return Result(code=a_result_removed.code(), message=a_result_removed.message())

        await SendToUser.send_to_user(
            user_id=user_id,
            message=LibraryMediaRemovedMessage(publicId=media_public_id),
        )

        return Result(code=ResultCode.OK, message="OK", result=a_result_removed.result())

    @staticmethod
    async def unlike_media(
        session: AsyncSession, user_id: int, media_public_id: str
    ) -> Result[bool]:
        """Unlike a single song by public_id."""

        a_result_media: Result[CoreMediaRow] = await MediaAccess.get_media_from_public_id_async(
            session=session,
            public_id=media_public_id,
            media_type_keys=[MediaTypeEnum.SONG],
        )
        if a_result_media.is_not_ok():
            logger.error(f"Error getting song media. {a_result_media.info()}")
            return Result(code=a_result_media.code(), message=a_result_media.message())

        media: CoreMediaRow = a_result_media.result()

        a_result: Result[bool] = await UserLikedMediaAccess.remove_like_async(
            session=session, user_id=user_id, media_id=media.id
        )
        if a_result.is_not_ok():
            logger.error(f"Error unliking song. {a_result.info()}")
            return Result(code=a_result.code(), message=a_result.message())

        return Result(code=ResultCode.OK, message="OK", result=a_result.result())

    @staticmethod
    async def _album_song_ids_async(
        session: AsyncSession, album_public_id: str
    ) -> Result[list[int]]:
        """The core ids of an album's songs."""
        a_result_album_media: Result[
            CoreMediaRow
        ] = await MediaAccess.get_media_from_public_id_async(
            session=session,
            public_id=album_public_id,
            media_type_keys=[MediaTypeEnum.ALBUM],
        )
        if a_result_album_media.is_not_ok():
            logger.error(f"Error getting album media. {a_result_album_media.info()}")
            return Result(code=a_result_album_media.code(), message=a_result_album_media.message())
        song_ids = await CoreSongAccess.get_album_song_ids_async(
            session=session, album_id=a_result_album_media.result().id
        )
        if song_ids.is_not_ok():
            logger.error(f"Error getting album songs. {song_ids.info()}")
        return song_ids

    @staticmethod
    async def like_album(
        session: AsyncSession, user_id: int, album_public_id: str
    ) -> Result[list[UserLikedMediaRow]]:
        """Like all songs in an album by public_id."""

        song_ids = await User._album_song_ids_async(
            session=session, album_public_id=album_public_id
        )
        if song_ids.is_not_ok():
            return Result(code=song_ids.code(), message=song_ids.message())
        liked_songs: list[UserLikedMediaRow] = []
        for song_id in song_ids.result():
            a_result_like: Result[UserLikedMediaRow] = await UserLikedMediaAccess.add_like_async(
                session=session, user_id=user_id, media_id=song_id
            )
            if a_result_like.is_ok():
                liked_songs.append(a_result_like.result())
        return Result(code=ResultCode.OK, message="OK", result=liked_songs)

    @staticmethod
    async def unlike_album(
        session: AsyncSession, user_id: int, album_public_id: str
    ) -> Result[int]:
        """Unlike all songs in an album by public_id."""

        song_ids = await User._album_song_ids_async(
            session=session, album_public_id=album_public_id
        )
        if song_ids.is_not_ok():
            return Result(code=song_ids.code(), message=song_ids.message())
        unliked_count: int = 0
        for song_id in song_ids.result():
            a_result_unlike: Result[bool] = await UserLikedMediaAccess.remove_like_async(
                session=session, user_id=user_id, media_id=song_id
            )
            if a_result_unlike.is_ok():
                unliked_count += 1
        return Result(code=ResultCode.OK, message="OK", result=unliked_count)

    @staticmethod
    async def like_media_async(
        session: AsyncSession, user_id: int, public_ids: list[str]
    ) -> Result[list[UserLikedMediaRow]]:
        """Like multiple songs by public_ids."""

        return await UserLikedMediaAccess.add_likes_by_public_ids_async(
            session=session, user_id=user_id, public_ids=public_ids
        )

    @staticmethod
    async def unlike_songs(
        session: AsyncSession, user_id: int, song_public_ids: list[str]
    ) -> Result[int]:
        """Unlike multiple songs by public_ids."""

        unliked_count: int = 0

        for song_public_id in song_public_ids:
            a_result_media: Result[CoreMediaRow] = await MediaAccess.get_media_from_public_id_async(
                session=session,
                public_id=song_public_id,
                media_type_keys=[MediaTypeEnum.SONG],
            )
            if a_result_media.is_not_ok():
                logger.warning(f"Could not find media for song {song_public_id}. Skipping.")
                continue

            media: CoreMediaRow = a_result_media.result()

            a_result: Result[bool] = await UserLikedMediaAccess.remove_like_async(
                session=session, user_id=user_id, media_id=media.id
            )
            if a_result.is_ok():
                unliked_count += 1

        return Result(code=ResultCode.OK, message="OK", result=unliked_count)

    @staticmethod
    async def get_user_liked_media_public_ids(
        session: AsyncSession, user_id: int
    ) -> Result[list[str]]:
        """Get all liked song public IDs for a user."""

        a_result: Result[
            list[str]
        ] = await UserLikedMediaAccess.get_user_liked_media_public_ids_async(
            session=session, user_id=user_id
        )
        if a_result.is_not_ok():
            logger.error(f"Error getting liked songs. {a_result.info()}")
            return Result(code=a_result.code(), message=a_result.message())

        return Result(code=ResultCode.OK, message="OK", result=a_result.result())

    @staticmethod
    async def update_user_current_media(
        session: AsyncSession,
        user_id: int,
        queue_id: int,
        media_public_id: str,
    ) -> Result[bool]:
        """Update user's current queue media after validating the public ID matches."""

        a_result_queue_item: Result[
            UserQueueRow
        ] = await UserQueueAccess.get_queue_item_by_queue_id(
            session=session,
            user_id=user_id,
            queue_id=queue_id,
        )
        if a_result_queue_item.is_not_ok():
            logger.error(f"Error getting queue item. {a_result_queue_item.info()}")
            return Result(code=a_result_queue_item.code(), message=a_result_queue_item.message())

        queue_item: UserQueueRow = a_result_queue_item.result()

        if queue_item.media.public_id != media_public_id:
            logger.error(
                f"Media public ID mismatch. Expected "
                f"{queue_item.media.public_id}, got {media_public_id}"
            )
            return Result(code=ResultCode.VALIDATION_ERROR, message="Media public ID mismatch")

        a_result_user: Result[UserRow] = await UserAccess.get_user_from_id(
            session=session, user_id=user_id
        )
        if a_result_user.is_not_ok():
            logger.error(f"Error getting user. {a_result_user.info()}")
            return Result(code=a_result_user.code(), message=a_result_user.message())

        return await UserAccess.update_user_current_queue_id_async(
            session=session, user_id=user_id, queue_id=queue_id
        )

    @staticmethod
    async def update_user_current_time(
        session: AsyncSession, user_id: int, current_time_ms: int, media_public_id: str
    ) -> Result[bool]:
        """Update user's current playback time."""

        a_result_user: Result[UserRow] = await UserAccess.get_user_from_id(
            session=session, user_id=user_id
        )
        if a_result_user.is_not_ok():
            logger.error(f"Error getting user. {a_result_user.info()}")
            return Result(code=a_result_user.code(), message=a_result_user.message())

        return await UserAccess.update_user_current_time_async(
            session=session, user_id=user_id, current_time_ms=current_time_ms
        )

    @staticmethod
    async def add_user_current_time_seek_async(
        session: AsyncSession,
        user_id: int,
        media_id: int,
        time_from: float,
        time_to: float,
    ) -> ResultCode:
        a_result: Result[UserSeeksRow] = await UserAccess.add_user_current_time_seek_async(
            session=session,
            user_id=user_id,
            media_id=media_id,
            time_from=time_from,
            time_to=time_to,
        )
        if a_result.is_not_ok():
            logger.error(f"Error adding user current time seek. {a_result.info()}")
            return ResultCode(code=a_result.code(), message=a_result.message())

        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    async def save_user_queue_async(
        session: AsyncSession,
        user_id: int,
        queue_items: list[QueueItem],
    ) -> ResultCode:
        # The queue is replaced below. If the stored current queue id does not
        # exist in the new queue, the reference is stale (queue ids are reused
        # across plays), which would make a later restart resume the wrong song.
        # The reset is performed atomically with the save.
        a_result_user: Result[UserRow] = await UserAccess.get_user_from_id(
            session=session, user_id=user_id
        )
        if a_result_user.is_not_ok():
            logger.error(f"Error getting user. {a_result_user.info()}")
            return ResultCode(code=a_result_user.code(), message=a_result_user.message())

        current_queue_id: int | None = a_result_user.result().current_queue_id
        valid_queue_ids: list[int] = [item.queue_id for item in queue_items]
        reset_current_queue_id: bool = (
            current_queue_id is not None and current_queue_id not in valid_queue_ids
        )

        a_result: Result[bool] = await UserQueueAccess.save_user_queue_async(
            session=session,
            user_id=user_id,
            queue_items=queue_items,
            reset_current_queue_id=reset_current_queue_id,
            expected_current_queue_id=(current_queue_id if reset_current_queue_id else None),
        )

        if a_result.is_not_ok():
            logger.error(f"Error saving user queue. {a_result.info()}")
            return ResultCode(code=a_result.code(), message=a_result.message())

        if reset_current_queue_id:
            logger.warning(
                f"Queue replaced without current queue id {current_queue_id}; "
                f"resetting current queue id."
            )

        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    async def insert_user_queue_items_async(
        session: AsyncSession,
        user_id: int,
        public_ids: list[str],
        list_public_id: str | None,
        position: Literal["TOP", "NEXT", "RANDOM", "END"],
        time_bounds: list[QueueTimeBounds] | None = None,
    ) -> Result[bool]:
        """Resolve public identifiers once and insert into the server queue."""
        medias = await MediaAccess.get_medias_from_public_ids_async(
            session=session,
            public_ids=public_ids + ([list_public_id] if list_public_id else []),
            media_type_keys=None,
        )
        if medias.is_not_ok():
            logger.error(f"Error resolving queue insert medias. {medias.info()}")
            return Result(code=medias.code(), message=medias.message())
        by_id = {media.public_id: media for media in medias.result()}
        allowed_types = {
            MediaTypeEnum.SONG.value,
            MediaTypeEnum.VIDEO.value,
            MediaTypeEnum.RADIO.value,
        }
        if any(
            public_id not in by_id or by_id[public_id].media_type_key not in allowed_types
            for public_id in public_ids
        ):
            logger.error("Queue insert contains missing or unplayable medias")
            return Result(code=ResultCode.NOT_FOUND, message="Queue media not found")
        result = await UserQueueAccess.insert_queue_items_async(
            session=session,
            user_id=user_id,
            media_ids=[by_id[public_id].id for public_id in public_ids],
            list_media_id=by_id[list_public_id].id if list_public_id in by_id else None,
            position=position,
            time_bounds=time_bounds,
        )
        if result.is_not_ok():
            logger.error(f"Error inserting queue medias. {result.info()}")
        return result

    @staticmethod
    async def remove_user_queue_item_async(
        session: AsyncSession,
        user_id: int,
        media_public_id: str,
        sorted_index: int,
    ) -> ResultCode:
        result = await UserQueueAccess.remove_queue_item_async(
            session=session,
            user_id=user_id,
            media_public_id=media_public_id,
            sorted_index=sorted_index,
        )
        if result.is_not_ok():
            logger.error(f"Error removing queue item. {result.info()}")
            return ResultCode(code=result.code(), message=result.message())
        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    async def move_user_queue_item_async(
        session: AsyncSession,
        user_id: int,
        media_public_id: str,
        source_index: int,
        destination_index: int,
        queue_type: QueueTypeEnum,
    ) -> ResultCode:
        result = await UserQueueAccess.move_queue_item_async(
            session=session,
            user_id=user_id,
            media_public_id=media_public_id,
            source_index=source_index,
            destination_index=destination_index,
            queue_type=queue_type,
        )
        if result.is_not_ok():
            logger.error(f"Error moving queue item. {result.info()}")
            return ResultCode(code=result.code(), message=result.message())
        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    async def update_lang_async(
        session: AsyncSession, user_id: int, lang_code: str
    ) -> Result[bool]:
        """Update the user's language by language code."""

        a_result_lang: Result[LanguageRow] = await LanguageAccess.get_language_from_code(
            session=session, lang_code=lang_code
        )
        if a_result_lang.is_not_ok():
            logger.error(f"Error getting language. {a_result_lang.info()}")
            return Result(code=ResultCode.BAD_REQUEST, message="Invalid language code")

        a_result_user: Result[UserRow] = await UserAccess.get_user_from_id(
            session=session, user_id=user_id
        )
        if a_result_user.is_not_ok():
            logger.error(f"Error getting user. {a_result_user.info()}")
            return Result(code=a_result_user.code(), message=a_result_user.message())

        return await UserAccess.update_user_lang_async(
            session=session, user_id=user_id, lang_id=a_result_lang.result().id
        )

    @staticmethod
    async def update_theme_async(
        session: AsyncSession, user: UserRow, theme: ThemePreference
    ) -> Result[bool]:
        """Update a user's theme through the access boundary."""
        result = await UserAccess.update_theme_async(session=session, user=user, theme=theme)
        if result.is_not_ok():
            logger.error("Cannot update user theme: %s", result.info())
        return result

    @staticmethod
    async def update_download_settings_async(
        session: AsyncSession, user: UserRow, auto_add: bool
    ) -> Result[bool]:
        """Update the download preference through the access layer."""
        return await UserAccess.update_download_settings_async(
            session=session, user=user, auto_add=auto_add
        )

    @staticmethod
    async def update_volume_async(
        session: AsyncSession, user_id: int, volume: float
    ) -> Result[bool]:
        """Save a user preference without changing other clients' active volume."""
        return await UserAccess.update_user_volume_async(
            session=session, user_id=user_id, volume=volume
        )

    @staticmethod
    async def update_crossfade_async(
        session: AsyncSession, user_id: int, crossfade_ms: int
    ) -> Result[bool]:
        """Update the user's crossfade setting."""

        a_result_user: Result[UserRow] = await UserAccess.get_user_from_id(
            session=session, user_id=user_id
        )
        if a_result_user.is_not_ok():
            logger.error(f"Error getting user. {a_result_user.info()}")
            return Result(code=a_result_user.code(), message=a_result_user.message())

        return await UserAccess.update_user_crossfade_async(
            session=session, user_id=user_id, crossfade_ms=crossfade_ms
        )

    @staticmethod
    async def update_password_async(
        session: AsyncSession, user_id: int, password_hash: str
    ) -> Result[bool]:
        """Update the user's password hash."""

        a_result_user: Result[UserRow] = await UserAccess.get_user_from_id(
            session=session, user_id=user_id
        )
        if a_result_user.is_not_ok():
            logger.error(f"Error getting user. {a_result_user.info()}")
            return Result(code=a_result_user.code(), message=a_result_user.message())

        return await UserAccess.update_user_password_async(
            session=session, user_id=user_id, password_hash=password_hash
        )

    @staticmethod
    async def change_queue_type_async(
        session: AsyncSession, user_id: int, queue_type: QueueTypeEnum
    ) -> Result[bool]:
        return await UserQueueAccess.change_queue_type_async(
            session=session, user_id=user_id, queue_type=queue_type
        )

    @staticmethod
    async def update_queue_type_async(
        session: AsyncSession, user_id: int, queue_type: QueueTypeEnum
    ) -> Result[bool]:
        """Set the user's queue type directly."""

        a_result_user: Result[UserRow] = await UserAccess.get_user_from_id(
            session=session, user_id=user_id
        )
        if a_result_user.is_not_ok():
            logger.error(f"Error getting user. {a_result_user.info()}")
            return Result(code=a_result_user.code(), message=a_result_user.message())

        return await UserAccess.update_user_queue_type_async(
            session=session, user_id=user_id, queue_type_key=queue_type.value
        )

    @staticmethod
    async def toggle_random_queue_async(session: AsyncSession, user_id: int) -> Result[bool]:
        """Toggle the user's random queue mode."""

        a_result_user: Result[UserRow] = await UserAccess.get_user_from_id(
            session=session, user_id=user_id
        )
        if a_result_user.is_not_ok():
            logger.error(f"Error getting user. {a_result_user.info()}")
            return Result(code=a_result_user.code(), message=a_result_user.message())

        new_queue_type_key = 2 if a_result_user.result().queue_type_key == 1 else 1
        return await UserAccess.update_user_queue_type_async(
            session=session, user_id=user_id, queue_type_key=new_queue_type_key
        )

    @staticmethod
    async def cycle_repeat_mode_async(session: AsyncSession, user_id: int) -> Result[bool]:
        """Cycle the user's repeat mode."""

        a_result_user: Result[UserRow] = await UserAccess.get_user_from_id(
            session=session, user_id=user_id
        )
        if a_result_user.is_not_ok():
            logger.error(f"Error getting user. {a_result_user.info()}")
            return Result(code=a_result_user.code(), message=a_result_user.message())

        current_mode: int = a_result_user.result().repeat_mode_key
        new_repeat_mode_key = 1 if current_mode >= 3 else current_mode + 1
        return await UserAccess.update_user_repeat_mode_async(
            session=session, user_id=user_id, repeat_mode_key=new_repeat_mode_key
        )

    @staticmethod
    async def add_user_media_clicked_async(
        session: AsyncSession, user_id: int, media_public_id: str
    ) -> Result[bool]:
        """Record that a user clicked on a media item."""

        a_result_media: Result[CoreMediaRow] = await MediaAccess.get_media_from_public_id_async(
            session=session,
            public_id=media_public_id,
            media_type_keys=None,
        )
        if a_result_media.is_not_ok():
            logger.error(f"Error getting media. {a_result_media.info()}")
            return Result(code=a_result_media.code(), message=a_result_media.message())

        a_result: Result[UserMediaClickedRow] = await UserAccess.add_user_media_clicked_async(
            session=session,
            user_id=user_id,
            media_id=a_result_media.result().id,
        )
        if a_result.is_not_ok():
            logger.error(f"Error adding media click. {a_result.info()}")
            return Result(code=a_result.code(), message=a_result.message())

        return Result(code=ResultCode.OK, message="OK", result=True)

    @staticmethod
    async def add_user_skipped_media_async(
        session: AsyncSession,
        user_id: int,
        media_public_id: str,
        direction: SkipDirectionEnum,
    ) -> Result[bool]:
        """Record that a user skipped a media item."""

        a_result_media: Result[CoreMediaRow] = await MediaAccess.get_media_from_public_id_async(
            session=session,
            public_id=media_public_id,
            media_type_keys=None,
        )
        if a_result_media.is_not_ok():
            logger.error(f"Error getting media. {a_result_media.info()}")
            return Result(code=a_result_media.code(), message=a_result_media.message())

        a_result: Result[UserSkippedMediaRow] = await UserAccess.add_user_skipped_media_async(
            session=session,
            user_id=user_id,
            media_id=a_result_media.result().id,
            skip_direction_key=direction.value,
        )
        if a_result.is_not_ok():
            logger.error(f"Error adding media skip. {a_result.info()}")
            return Result(code=a_result.code(), message=a_result.message())

        return Result(code=ResultCode.OK, message="OK", result=True)

    @staticmethod
    async def add_user_media_listened_async(
        session: AsyncSession, user_id: int, media_id: int
    ) -> Result[bool]:
        """Record that a user has listened to a media item (>=90% of song)."""

        a_result: Result[UserMediaListenedRow] = await UserAccess.add_user_media_listened_async(
            session=session,
            user_id=user_id,
            media_id=media_id,
        )
        if a_result.is_not_ok():
            logger.error(f"Error adding media listened. {a_result.info()}")
            return Result(code=a_result.code(), message=a_result.message())

        from core.framework.friend.listeningBadges import ListeningBadges

        rewards = await ListeningBadges.refresh_user_async(session=session, user_id=user_id)
        if rewards.is_not_ok():
            logger.error("Error awarding listen emblems: %s", rewards.info())
            return Result(code=rewards.code(), message=rewards.message())
        return Result(code=ResultCode.OK, message="OK", result=True)

    @staticmethod
    async def record_media_listen_interval_async(
        session: AsyncSession,
        user_id: int,
        media_id: int,
        time_ms_start: int,
        time_ms_end: int,
        started_at: datetime | None = None,
    ) -> Result[UserMediaListenIntervalRow]:
        """Insert a new listen interval and return the created row."""

        a_result: Result[
            UserMediaListenIntervalRow
        ] = await UserAccess.add_user_media_listen_interval_async(
            started_at=started_at,
            session=session,
            user_id=user_id,
            media_id=media_id,
            time_ms_start=time_ms_start,
            time_ms_end=time_ms_end,
        )
        if a_result.is_not_ok():
            logger.error(f"Error recording listen interval. {a_result.info()}")
            return Result(code=a_result.code(), message=a_result.message())

        return Result(code=ResultCode.OK, message="OK", result=a_result.result())

    @staticmethod
    async def update_media_listen_interval_end_async(
        session: AsyncSession,
        interval_id: int,
        time_ms_end: int,
    ) -> ResultCode:
        """Update the end time of an existing open listen interval."""

        a_result: ResultCode = await UserAccess.update_user_media_listen_interval_end_async(
            session=session,
            interval_id=interval_id,
            time_ms_end=time_ms_end,
        )
        if a_result.is_not_ok():
            logger.error(f"Error updating listen interval end. {a_result.info()}")
            return ResultCode(code=a_result.code(), message=a_result.message())

        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    async def update_listening_heatmap_async(
        session: AsyncSession, user_id: int, enabled: bool
    ) -> Result[bool]:
        """Update listening history visibility for a user."""
        result = await UserAccess.update_user_listening_heatmap_async(
            session=session, user_id=user_id, enabled=enabled
        )
        if result.is_not_ok():
            logger.error("Cannot update listening history preference: %s", result.info())
        return result

    @staticmethod
    async def update_loudness_normalization_async(
        session: AsyncSession, user_id: int, enabled: bool
    ) -> Result[bool]:
        """Turn loudness-normalized playback on or off for a user."""
        result = await UserAccess.update_user_loudness_normalization_async(
            session=session, user_id=user_id, enabled=enabled
        )
        if result.is_not_ok():
            logger.error("Cannot update loudness preference: %s", result.info())
        return result

    @staticmethod
    async def update_mobile_start_page_async(
        session: AsyncSession, user_id: int, start_in_library: bool
    ) -> Result[bool]:
        """Choose whether a user's mobile app opens on the library or on home."""
        result = await UserAccess.update_user_mobile_start_page_async(
            session=session, user_id=user_id, start_in_library=start_in_library
        )
        if result.is_not_ok():
            logger.error("Cannot update mobile start page: %s", result.info())
        return result

    @staticmethod
    async def update_library_preferences_async(
        session: AsyncSession,
        user_id: int,
        view: LibraryView,
        sort: LibrarySort,
        filter: LibraryFilter,
    ) -> Result[bool]:
        """Choose how a user's library screen is shown on every device."""
        result = await UserAccess.update_user_library_preferences_async(
            session=session, user_id=user_id, view=view, sort=sort, filter=filter
        )
        if result.is_not_ok():
            logger.error("Cannot update library preferences: %s", result.info())
        return result
