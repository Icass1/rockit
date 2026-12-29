from logging import Logger
from typing import Literal, cast

from argon2 import PasswordHasher
from fastapi import APIRouter, Depends, File, HTTPException, Path, Query, Request, UploadFile
from sqlalchemy.ext.asyncio.session import AsyncSession

from core.access.db.ormModels.image import ImageRow
from core.access.db.ormModels.user import UserRow
from core.access.db.ormModels.user_library_media import UserLibraryMediaRow
from core.access.db.ormModels.user_liked_media import UserLikedMediaRow
from core.enums.queueTypeEnum import QueueTypeEnum
from core.enums.repeatModeEnum import RepeatModeEnum
from core.framework.media.image import Image
from core.framework.notification import Notification
from core.framework.user.libraryFolders import LibraryFolders
from core.framework.user.profileImage import (
    MAX_PROFILE_IMAGE_BYTES,
    upload_profile_image_async,
)
from core.framework.user.user import User
from core.middlewares.authMiddleware import AuthMiddleware
from core.middlewares.dbSessionMiddleware import DBSessionMiddleware
from core.requests.insertQueueItemsRequest import InsertQueueItemsRequest
from core.requests.libraryFolderLinkRequest import LibraryFolderLinkRequest
from core.requests.libraryFolderRequest import LibraryFolderRequest
from core.requests.libraryFolderSelectionRequest import LibraryFolderSelectionRequest
from core.requests.likeMediaRequest import LikeMediaRequest
from core.requests.moveLibraryMediaRequest import MoveLibraryMediaRequest
from core.requests.moveQueueItemRequest import MoveQueueItemRequest
from core.requests.notificationRequests import UpdateNotificationSubscriptionsRequest
from core.requests.updateCrossfadeRequest import UpdateCrossfadeRequest
from core.requests.updateDownloadSettingsRequest import UpdateDownloadSettingsRequest
from core.requests.updateLangRequest import UpdateLangRequest
from core.requests.updateLibraryPreferencesRequest import UpdateLibraryPreferencesRequest
from core.requests.updateListeningHeatmapRequest import UpdateListeningHeatmapRequest
from core.requests.updateLoudnessNormalizationRequest import (
    UpdateLoudnessNormalizationRequest,
)
from core.requests.updateMobileStartPageRequest import UpdateMobileStartPageRequest
from core.requests.updatePasswordRequest import UpdatePasswordRequest
from core.requests.updateThemeRequest import UpdateThemeRequest
from core.requests.updateVolumeRequest import UpdateVolumeRequest
from core.requests.wsMessages import QueueTypeRequest
from core.responses.baseAlbumWithoutSongsResponse import (
    BaseAlbumWithoutSongsResponse,
)
from core.responses.basePlaylistWithoutMediasResponse import (
    BasePlaylistWithoutMediasResponse,
)
from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from core.responses.baseStationResponse import BaseStationResponse
from core.responses.baseVideoResponse import BaseVideoResponse
from core.responses.libraryFolderLinkResponse import LibraryFolderLinkResponse
from core.responses.libraryFolderResponse import LibraryFolderResponse
from core.responses.libraryMediasResponse import (
    LibraryMediasResponse,
)
from core.responses.likedMediaResponse import LikedMediaResponse
from core.responses.notificationResponses import (
    NotificationEventResponse,
    NotificationSubscriptionsResponse,
)
from core.responses.okResponse import OkResponse
from core.responses.queueResponse import QueueResponse
from core.responses.queueTypeMessage import QueueTypeMessage
from core.responses.sessionResponse import SessionResponse
from core.responses.sharedFolderResponse import SharedFolderResponse
from core.responses.userSettingsResponse import UserSettingsResponse
from core.types.libraryMediaTypes import LibraryResponseItem
from core.utils.timeIt import time_it
from logger import getLogger
from result import Result, ResultCode

ph = PasswordHasher(
    time_cost=2,
    memory_cost=19456,
    parallelism=1,
)

logger: Logger = getLogger(name=__name__)
router = APIRouter(
    prefix="/user",
    dependencies=[Depends(dependency=AuthMiddleware.auth_dependency)],
    tags=["Core", "User"],
)


@router.get("")
async def get_user(request: Request) -> UserSettingsResponse:
    """Get user settings."""

    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    user: UserRow = a_result_user.result()
    return UserSettingsResponse(
        username=user.username,
        lang=user.language.lang_code,
        crossfade=user.cross_fade_ms,
        volume=user.volume,
        showListeningHeatmap=user.show_listening_heatmap,
        normalizeLoudness=user.normalize_loudness,
        mobileStartInLibrary=user.mobile_start_in_library,
        theme=user.theme,
        queueType=QueueTypeEnum(user.queue_type_enum),
        repeatMode=RepeatModeEnum(user.repeat_mode_enum),
    )


@router.post("/image", response_model=OkResponse)
async def upload_profile_image(request: Request, file: UploadFile = File(...)) -> OkResponse:
    current_user: Result[UserRow] = AuthMiddleware.get_current_user(request)
    if current_user.is_not_ok():
        logger.error("Cannot identify profile image owner: %s", current_user.info())
        raise HTTPException(status_code=current_user.get_http_code(), detail=current_user.message())
    try:
        data = await file.read(MAX_PROFILE_IMAGE_BYTES + 1)
    finally:
        await file.close()
    result = await upload_profile_image_async(
        DBSessionMiddleware.get_session(request), current_user.result().id, data
    )
    if result.is_not_ok():
        logger.error("Profile image upload failed: %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()


@router.get("/notification-events")
async def get_notification_events() -> list[NotificationEventResponse]:
    """List the notification types users can subscribe to."""
    return Notification.list_events()


@router.get("/notification-subscriptions")
async def get_notification_subscriptions(request: Request) -> NotificationSubscriptionsResponse:
    """Get notification preferences for the authenticated user."""
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        logger.error(f"Error getting current user. {a_result_user.info()}")
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    user: UserRow = a_result_user.result()
    result = await Notification.get_subscriptions_async(session=session, user_id=user.id)
    if result.is_not_ok():
        logger.error(f"Error getting notification subscriptions. {result.info()}")
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()


@router.patch("/notification-subscriptions")
async def set_notification_subscriptions(
    request: Request, payload: UpdateNotificationSubscriptionsRequest
) -> NotificationSubscriptionsResponse:
    """Update notification preferences for the authenticated user."""
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        logger.error(f"Error getting current user. {a_result_user.info()}")
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    result = await Notification.set_subscriptions_async(
        session=session,
        user_id=a_result_user.result().id,
        event_keys=payload.eventKeys,
    )
    if result.is_not_ok():
        logger.error(f"Error updating notification subscriptions. {result.info()}")
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()


@router.get("/session")
async def get_session(request: Request) -> SessionResponse:
    """TODO"""

    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        logger.error("Error getting current user.")
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    image: ImageRow = a_result_user.result().image

    a_result_image_url: Result[str] = await Image.get_internal_image_url_async(image=image)
    if a_result_image_url.is_not_ok():
        logger.error(f"Error getting image URL. {a_result_image_url.info()}")
        raise HTTPException(
            status_code=a_result_image_url.get_http_code(),
            detail=a_result_image_url.message(),
        )

    return SessionResponse(
        username=a_result_user.result().username,
        image=a_result_image_url.result(),
        admin=a_result_user.result().admin,
        queueType=QueueTypeEnum(value=a_result_user.result().queue_type_key),
        repeatMode=RepeatModeEnum(value=a_result_user.result().repeat_mode_key),
        currentTimeMs=a_result_user.result().current_time_ms,
        volume=a_result_user.result().volume,
        showListeningHeatmap=a_result_user.result().show_listening_heatmap,
        normalizeLoudness=a_result_user.result().normalize_loudness,
        mobileStartInLibrary=a_result_user.result().mobile_start_in_library,
        autoAddToLibrary=a_result_user.result().auto_add_downloads_to_library,
        theme=a_result_user.result().theme,
        libraryView=a_result_user.result().library_view,
        librarySort=a_result_user.result().library_sort,
        libraryFilter=a_result_user.result().library_filter,
    )


@router.post("/theme")
async def update_theme(request: Request, payload: UpdateThemeRequest) -> OkResponse:
    """Persist only the authenticated user's interface theme."""
    current_user: Result[UserRow] = AuthMiddleware.get_current_user(request=request)
    if current_user.is_not_ok():
        logger.error("Cannot identify theme preference owner: %s", current_user.info())
        raise HTTPException(status_code=current_user.get_http_code(), detail=current_user.message())
    result = await User.update_theme_async(
        session=DBSessionMiddleware.get_session(request=request),
        user=current_user.result(),
        theme=payload.theme,
    )
    if result.is_not_ok():
        logger.error("Cannot save theme preference: %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()


@router.post("/download-settings")
async def update_download_settings(
    request: Request, payload: UpdateDownloadSettingsRequest
) -> OkResponse:
    """Persist the authenticated user's download preference across devices."""
    current_user: Result[UserRow] = AuthMiddleware.get_current_user(request=request)
    if current_user.is_not_ok():
        logger.error("Cannot identify download preference owner: %s", current_user.info())
        raise HTTPException(status_code=current_user.get_http_code(), detail=current_user.message())
    result = await User.update_download_settings_async(
        session=DBSessionMiddleware.get_session(request=request),
        user=current_user.result(),
        auto_add=payload.autoAddToLibrary,
    )
    if result.is_not_ok():
        logger.error("Cannot save download preference: %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()


@router.get(path="/queue")
async def get_queue(
    request: Request,
    offset: int | None = Query(default=None, ge=0),
    limit: int = Query(default=50, ge=1, le=200),
    queue_type: Literal["SORTED", "RANDOM"] | None = Query(default=None),
) -> QueueResponse:
    """Get a bounded queue page. The first page is centered near current playback."""

    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        logger.error(f"Error getting current user. {a_result_user.info()}")
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)

    a_result_queue: Result[QueueResponse] = await User.get_user_queue_async(
        session=session,
        user_id=a_result_user.result().id,
        offset=offset,
        limit=limit,
        queue_type_override=QueueTypeEnum[queue_type] if queue_type else None,
    )
    if a_result_queue.is_not_ok():
        logger.error(f"Error getting user queue. {a_result_queue.info()}")
        raise HTTPException(
            status_code=a_result_queue.get_http_code(), detail=a_result_queue.message()
        )

    return a_result_queue.result()


@router.post("/queue/type", response_model=OkResponse)
async def change_queue_type(request: Request, payload: QueueTypeRequest) -> OkResponse:
    current_user = AuthMiddleware.get_current_user(request=request)
    if current_user.is_not_ok():
        logger.error(f"Cannot identify queue owner: {current_user.info()}")
        raise HTTPException(status_code=current_user.get_http_code(), detail=current_user.message())
    user_id = current_user.result().id
    result = await User.change_queue_type_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=user_id,
        queue_type=payload.queueType,
    )
    if result.is_not_ok():
        logger.error(f"Queue type update failed: {result.info()}")
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())

    from core.framework.websocket.webSocketManager import ws_manager

    state = ws_manager.user_playback_states.get(user_id)
    if state is not None:
        state.queue_type = payload.queueType.name
    await ws_manager.send_to_user_async(
        user_id=user_id, message=QueueTypeMessage(queueType=payload.queueType, refreshQueue=True)
    )
    return OkResponse()


@router.post(path="/queue/items", response_model=OkResponse)
async def insert_queue_items(
    request: Request,
    payload: InsertQueueItemsRequest,
) -> OkResponse:
    """Insert medias without receiving or loading the existing queue."""
    user = AuthMiddleware.get_current_user(request=request)
    if user.is_not_ok():
        logger.error(f"Error getting current user. {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())
    result = await User.insert_user_queue_items_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=user.result().id,
        public_ids=payload.mediaPublicIds,
        list_public_id=payload.listPublicId,
        position=payload.position,
        time_bounds=payload.timeBounds,
    )
    if result.is_not_ok():
        logger.error(f"Error inserting queue medias. {result.info()}")
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()


@router.delete(path="/queue/{media_public_id}/{sorted_index}", response_model=OkResponse)
async def remove_queue_item(
    request: Request,
    media_public_id: str,
    sorted_index: int = Path(ge=0),
) -> OkResponse:
    """Remove one queue occurrence without replacing the full queue."""
    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        logger.error(f"Error getting current user. {a_result_user.info()}")
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    result: ResultCode = await User.remove_user_queue_item_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=a_result_user.result().id,
        media_public_id=media_public_id,
        sorted_index=sorted_index,
    )
    if result.is_not_ok():
        logger.error(f"Error removing queue item. {result.info()}")
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()


@router.patch(
    path="/queue/{media_public_id}/{source_index}/move",
    response_model=OkResponse,
)
async def move_queue_item(
    request: Request,
    media_public_id: str,
    payload: MoveQueueItemRequest,
    source_index: int = Path(ge=0),
) -> OkResponse:
    """Move one queue occurrence without replacing or loading the full queue."""
    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        logger.error(f"Error getting current user. {a_result_user.info()}")
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    result: ResultCode = await User.move_user_queue_item_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=a_result_user.result().id,
        media_public_id=media_public_id,
        source_index=source_index,
        destination_index=payload.destinationIndex,
        queue_type=payload.queueType,
    )
    if result.is_not_ok():
        logger.error(f"Error moving queue item. {result.info()}")
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()


@router.post("/library/folders")
async def create_library_folder(
    request: Request, payload: LibraryFolderRequest
) -> LibraryFolderResponse:
    """Create a folder in the authenticated user's library."""
    user = AuthMiddleware.get_current_user(request=request)
    if user.is_not_ok():
        logger.error("Cannot identify library folder owner: %s", user.info())
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())
    result = await LibraryFolders.create_folder_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=user.result().id,
        name=payload.name,
        parent_public_id=payload.parentPublicId,
        color=payload.color,
    )
    if result.is_not_ok():
        logger.error("Cannot create library folder: %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()


@router.patch("/library/folders/{folder_public_id}")
async def update_library_folder(
    request: Request, folder_public_id: str, payload: LibraryFolderRequest
) -> LibraryFolderResponse:
    """Rename, recolour or move a folder of the authenticated user's library."""
    user = AuthMiddleware.get_current_user(request=request)
    if user.is_not_ok():
        logger.error("Cannot identify library folder owner: %s", user.info())
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())
    result = await LibraryFolders.update_folder_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=user.result().id,
        public_id=folder_public_id,
        name=payload.name,
        parent_public_id=payload.parentPublicId,
        color=payload.color,
    )
    if result.is_not_ok():
        logger.error("Cannot update library folder: %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()


@router.patch("/library/folders/{folder_public_id}/link")
async def set_library_folder_link(
    request: Request, folder_public_id: str, payload: LibraryFolderLinkRequest
) -> LibraryFolderLinkResponse:
    user = AuthMiddleware.get_current_user(request=request)
    if user.is_not_ok():
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())
    result = await LibraryFolders.set_link_async(
        DBSessionMiddleware.get_session(request=request),
        user.result().id,
        folder_public_id,
        payload.enabled,
    )
    if result.is_not_ok():
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()


@router.get("/library/shared-folder/{token}")
async def get_shared_folder(request: Request, token: str) -> SharedFolderResponse:
    user = AuthMiddleware.get_current_user(request=request)
    if user.is_not_ok():
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())
    result = await LibraryFolders.shared_async(
        DBSessionMiddleware.get_session(request=request), user.result().id, token
    )
    if result.is_not_ok():
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()


@router.delete("/library/folders/{folder_public_id}")
async def delete_library_folder(request: Request, folder_public_id: str) -> OkResponse:
    return await _remove_folder(request, folder_public_id, dissolve=False)


@router.delete("/library/folders/{folder_public_id}/group")
async def dissolve_library_folder(request: Request, folder_public_id: str) -> OkResponse:
    """Promote contents one level without removing any library entries."""
    return await _remove_folder(request, folder_public_id, dissolve=True)


async def _remove_folder(request: Request, folder_public_id: str, dissolve: bool) -> OkResponse:
    user = AuthMiddleware.get_current_user(request=request)
    if user.is_not_ok():
        logger.error("Cannot identify library folder owner: %s", user.info())
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())
    result = await LibraryFolders.delete_folder_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=user.result().id,
        public_id=folder_public_id,
        dissolve=dissolve,
    )
    if result.is_not_ok():
        logger.error("Cannot delete library folder: %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()


@router.patch("/library/media/{media_public_id}/folder")
async def move_library_media(
    request: Request, media_public_id: str, payload: MoveLibraryMediaRequest
) -> OkResponse:
    """Move a saved media to a folder, or to the library's top level."""
    user = AuthMiddleware.get_current_user(request=request)
    if user.is_not_ok():
        logger.error("Cannot identify library media owner: %s", user.info())
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())
    result = await LibraryFolders.move_media_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=user.result().id,
        media_public_id=media_public_id,
        folder_public_id=payload.folderPublicId,
    )
    if result.is_not_ok():
        logger.error("Cannot move library media: %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()


@router.patch("/library/folder-selection")
async def move_library_selection(
    request: Request, payload: LibraryFolderSelectionRequest
) -> OkResponse:
    """Move selected library items to a folder, or to the library's top level."""
    user = AuthMiddleware.get_current_user(request=request)
    if user.is_not_ok():
        logger.error("Cannot identify library media owner: %s", user.info())
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())
    result = await LibraryFolders.move_selection_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=user.result().id,
        media_public_ids=payload.mediaPublicIds,
        folder_public_id=payload.folderPublicId,
    )
    if result.is_not_ok():
        logger.error("Cannot move library media: %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()


@router.get(path="/library/medias")
@time_it
async def get_user_library_medias(
    request: Request,
) -> LibraryMediasResponse:
    """Get everything in the user's library, with its folders."""

    session: AsyncSession = DBSessionMiddleware.get_session(request)

    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        logger.error(f"Error getting current user. {a_result_user.info()}")
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    a_result_library_media = await User.get_user_library_medias(
        session, user_id=a_result_user.result().id
    )

    if a_result_library_media.is_not_ok():
        logger.error(f"Error getting user library medias. {a_result_library_media.info()}")
        raise HTTPException(
            status_code=a_result_library_media.get_http_code(),
            detail=a_result_library_media.message(),
        )

    folders = await LibraryFolders.get_folders_async(
        session=session, user_id=a_result_user.result().id
    )
    if folders.is_not_ok():
        logger.error("Error getting library folders. %s", folders.info())
        raise HTTPException(status_code=folders.get_http_code(), detail=folders.message())

    library_media = a_result_library_media.result() or []

    albums = cast(
        list[LibraryResponseItem[BaseAlbumWithoutSongsResponse]],
        [m for m in library_media if m.item.type == "album"],
    )
    playlists = cast(
        list[LibraryResponseItem[BasePlaylistWithoutMediasResponse]],
        [m for m in library_media if m.item.type == "playlist"],
    )
    songs = cast(
        list[LibraryResponseItem[BaseSongWithAlbumResponse]],
        [m for m in library_media if m.item.type == "song"],
    )
    videos = cast(
        list[LibraryResponseItem[BaseVideoResponse]],
        [m for m in library_media if m.item.type == "video"],
    )
    stations = cast(
        list[LibraryResponseItem[BaseStationResponse]],
        [m for m in library_media if m.item.type == "station"],
    )

    return LibraryMediasResponse(
        albums=albums,
        playlists=playlists,
        songs=songs,
        videos=videos,
        stations=stations,
        shared=[],
        folders=folders.result(),
    )


@router.get(path="/library/media/{media_public_id}")
async def add_media_to_library(request: Request, media_public_id: str) -> OkResponse:
    """Add media to the user's library."""

    session: AsyncSession = DBSessionMiddleware.get_session(request)

    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        logger.error(f"Error getting current user. {a_result_user.info()}")
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    a_result: Result[UserLibraryMediaRow] = await User.add_media_to_library(
        session=session,
        user_id=a_result_user.result().id,
        media_public_id=media_public_id,
    )
    if a_result.is_not_ok():
        logger.error(f"Error adding media to library. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return OkResponse()


@router.delete(path="/library/media/{media_public_id}")
async def remove_media_from_library(request: Request, media_public_id: str) -> OkResponse:
    """Remove media from the user's library."""

    session: AsyncSession = DBSessionMiddleware.get_session(request)

    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        logger.error(f"Error getting current user. {a_result_user.info()}")
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    a_result: Result[bool] = await User.remove_media_from_library(
        session=session,
        user_id=a_result_user.result().id,
        media_public_id=media_public_id,
    )
    if a_result.is_not_ok():
        logger.error(f"Error removing media from library. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return OkResponse()


@router.get("/liked-media")
async def get_liked_media(request: Request) -> LikedMediaResponse:
    """Get all liked media public IDs for the current user."""

    session: AsyncSession = DBSessionMiddleware.get_session(request)

    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        logger.error(f"Error getting current user. {a_result_user.info()}")
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    a_result: Result[list[str]] = await User.get_user_liked_media_public_ids(
        session=session, user_id=a_result_user.result().id
    )
    if a_result.is_not_ok():
        logger.error(f"Error getting liked media. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return LikedMediaResponse(media=a_result.result())


@router.delete("/like/media/{media_public_id}")
async def unlike_media(request: Request, media_public_id: str) -> OkResponse:
    """Unlike a single media by public_id."""

    session: AsyncSession = DBSessionMiddleware.get_session(request)

    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        logger.error(f"Error getting current user. {a_result_user.info()}")
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    a_result = await User.unlike_media(
        session=session,
        user_id=a_result_user.result().id,
        media_public_id=media_public_id,
    )
    if a_result.is_not_ok():
        logger.error(f"Error unliking media. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return OkResponse()


@router.post("/like/media")
async def like_media_async(request: Request, payload: LikeMediaRequest) -> OkResponse:
    """Like multiple media by public_ids."""

    session: AsyncSession = DBSessionMiddleware.get_session(request)

    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        logger.error(f"Error getting current user. {a_result_user.info()}")
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    a_result: Result[list[UserLikedMediaRow]] = await User.like_media_async(
        session=session,
        user_id=a_result_user.result().id,
        public_ids=payload.publicIds,
    )
    if a_result.is_not_ok():
        logger.error(f"Error liking media. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return OkResponse()


@router.post("/lang")
async def update_lang(request: Request, payload: UpdateLangRequest) -> OkResponse:
    """Update user language."""
    session: AsyncSession = DBSessionMiddleware.get_session(request)

    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    a_result: Result[bool] = await User.update_lang_async(
        session=session,
        user_id=a_result_user.result().id,
        lang_code=payload.lang,
    )
    if a_result.is_not_ok():
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return OkResponse()


@router.post("/crossfade")
async def update_crossfade(request: Request, payload: UpdateCrossfadeRequest) -> OkResponse:
    """Update user crossfade."""
    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    crossfade = payload.crossfade
    if crossfade < 0:
        raise HTTPException(status_code=400, detail="Invalid crossfade value")

    session: AsyncSession = DBSessionMiddleware.get_session(request)

    a_result: Result[bool] = await User.update_crossfade_async(
        session=session,
        user_id=a_result_user.result().id,
        crossfade_ms=crossfade,
    )
    if a_result.is_not_ok():
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return OkResponse()


@router.post("/volume")
async def update_volume(request: Request, payload: UpdateVolumeRequest) -> OkResponse:
    """Persist volume for the authenticated user only."""
    current_user = AuthMiddleware.get_current_user(request=request)
    if current_user.is_not_ok():
        logger.error("Cannot identify volume preference owner: %s", current_user.info())
        raise HTTPException(status_code=current_user.get_http_code(), detail=current_user.message())
    result = await User.update_volume_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=current_user.result().id,
        volume=payload.volume,
    )
    if result.is_not_ok():
        logger.error("Cannot save volume preference: %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()


@router.post("/password")
async def update_password(request: Request, payload: UpdatePasswordRequest) -> OkResponse:
    """Update user password."""
    session: AsyncSession = DBSessionMiddleware.get_session(request)

    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    new_password = payload.password
    if len(new_password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")

    password_hash = ph.hash(new_password)

    a_result: Result[bool] = await User.update_password_async(
        session=session,
        user_id=a_result_user.result().id,
        password_hash=password_hash,
    )
    if a_result.is_not_ok():
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return OkResponse()


@router.patch("/repeat-mode")
async def cycle_repeat_mode(request: Request) -> OkResponse:
    """Cycle repeat mode."""
    session: AsyncSession = DBSessionMiddleware.get_session(request)

    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request)
    if a_result_user.is_not_ok():
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    a_result: Result[bool] = await User.cycle_repeat_mode_async(
        session=session, user_id=a_result_user.result().id
    )
    if a_result.is_not_ok():
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return OkResponse()


@router.post("/listening-heatmap")
async def update_listening_heatmap(
    request: Request, payload: UpdateListeningHeatmapRequest
) -> OkResponse:
    """Persist listening history visibility for the authenticated user."""
    current_user = AuthMiddleware.get_current_user(request=request)
    if current_user.is_not_ok():
        logger.error("Cannot identify listening history preference owner: %s", current_user.info())
        raise HTTPException(status_code=current_user.get_http_code(), detail=current_user.message())
    result = await User.update_listening_heatmap_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=current_user.result().id,
        enabled=payload.enabled,
    )
    if result.is_not_ok():
        logger.error("Cannot save listening history preference: %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()


@router.post("/loudness-normalization")
async def update_loudness_normalization(
    request: Request, payload: UpdateLoudnessNormalizationRequest
) -> OkResponse:
    """Persist whether the authenticated user's playback is loudness-normalized."""
    current_user = AuthMiddleware.get_current_user(request=request)
    if current_user.is_not_ok():
        logger.error("Cannot identify loudness preference owner: %s", current_user.info())
        raise HTTPException(status_code=current_user.get_http_code(), detail=current_user.message())
    result = await User.update_loudness_normalization_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=current_user.result().id,
        enabled=payload.enabled,
    )
    if result.is_not_ok():
        logger.error("Cannot save loudness preference: %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()


@router.post("/library-preferences")
async def update_library_preferences(
    request: Request, payload: UpdateLibraryPreferencesRequest
) -> OkResponse:
    """Persist how the authenticated user's library screen is shown."""
    current_user = AuthMiddleware.get_current_user(request=request)
    if current_user.is_not_ok():
        logger.error("Cannot identify library preferences owner: %s", current_user.info())
        raise HTTPException(status_code=current_user.get_http_code(), detail=current_user.message())
    result = await User.update_library_preferences_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=current_user.result().id,
        view=payload.view,
        sort=payload.sort,
        filter=payload.filter,
    )
    if result.is_not_ok():
        logger.error("Cannot save library preferences: %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()


@router.post("/mobile-start-page")
async def update_mobile_start_page(
    request: Request, payload: UpdateMobileStartPageRequest
) -> OkResponse:
    """Persist whether the authenticated user's mobile app opens on the library."""
    current_user = AuthMiddleware.get_current_user(request=request)
    if current_user.is_not_ok():
        logger.error("Cannot identify mobile start page owner: %s", current_user.info())
        raise HTTPException(status_code=current_user.get_http_code(), detail=current_user.message())
    result = await User.update_mobile_start_page_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=current_user.result().id,
        start_in_library=payload.startInLibrary,
    )
    if result.is_not_ok():
        logger.error("Cannot save mobile start page: %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()
