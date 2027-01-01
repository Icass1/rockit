from logging import Logger
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse

from core.access.db.ormModels.user import UserRow
from core.framework.downloader.downloadBrowser import DownloadBrowser
from core.framework.downloader.downloader import Downloader
from core.framework.downloader.downloadPlayback import DownloadPlayback
from core.middlewares.authMiddleware import AuthMiddleware
from core.middlewares.dbSessionMiddleware import DBSessionMiddleware
from core.requests.addFromUrlRequest import AddFromUrlRequest
from core.requests.startDownloadRequest import StartDownloadRequest
from core.requests.startFromSearchRequest import StartFromSearchRequest
from core.requests.startStreamRequest import StartStreamRequest
from core.responses.downloadBrowseResponse import (
    DownloadBrowseResponse,
    DownloadItemsPageResponse,
)
from core.responses.downloadsResponse import DownloadsResponse
from core.responses.downloadStreamResponse import DownloadStreamResponse
from core.responses.okResponse import OkResponse
from core.responses.startDownloadFromUrlResponse import (
    StartDownloadFromUrlResponse,
)
from core.responses.startDownloadResponse import StartDownloadResponse
from core.responses.startStreamResponse import StartStreamResponse
from logger import getLogger
from result import Result

logger: Logger = getLogger(name=__name__)
router = APIRouter(
    prefix="/downloader",
    dependencies=[Depends(dependency=AuthMiddleware.auth_dependency)],
    tags=["Core", "Download"],
)
public_router = APIRouter(prefix="/downloader", tags=["Core", "Download"])


@router.post("/start-downloads")
async def start_download(request: Request, payload: StartDownloadRequest) -> StartDownloadResponse:
    """Start downloading a list of songs grouped under a single download group."""

    session = DBSessionMiddleware.get_session(request=request)

    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request=request)
    if a_result_user.is_not_ok():
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    user: UserRow = a_result_user.result()

    a_result: Result[StartDownloadResponse] = await Downloader.download_multiple_medias_async(
        session=session,
        user_id=user.id,
        title=payload.title,
        public_ids=payload.ids,
        add_to_library=user.auto_add_downloads_to_library,
        replace_existing=payload.replaceExisting,
    )
    if a_result.is_not_ok():
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return a_result.result()


@router.post("/start-from-url")
async def start_download_from_url(
    request: Request, payload: AddFromUrlRequest
) -> StartDownloadFromUrlResponse:
    """Add media from a URL and immediately queue its download, atomically,
    so the download starts even if the client disconnects right after."""

    session = DBSessionMiddleware.get_session(request=request)

    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request=request)
    if a_result_user.is_not_ok():
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    user: UserRow = a_result_user.result()

    a_result: Result[StartDownloadFromUrlResponse] = await Downloader.start_download_from_url_async(
        session=session,
        user_id=user.id,
        url=payload.url,
        add_to_library=payload.addToLibrary or user.auto_add_downloads_to_library,
        add_to_playlist=payload.addToPlaylist,
        playlist_public_id=payload.playlistPublicId,
    )
    if a_result.is_not_ok():
        logger.error(f"Error starting download from URL. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return a_result.result()


@router.post("/start-from-search")
async def start_download_from_search(
    request: Request, payload: StartFromSearchRequest
) -> StartDownloadFromUrlResponse:
    """Find the best song match for an external discovery suggestion (artist +
    track) via one provider search, and queue its download atomically.

    This is the only provider search the discovery flow performs — on demand,
    one per suggestion the user actually taps.
    """

    session = DBSessionMiddleware.get_session(request=request)

    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request=request)
    if a_result_user.is_not_ok():
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    user: UserRow = a_result_user.result()

    a_result: Result[
        StartDownloadFromUrlResponse
    ] = await Downloader.start_download_from_search_async(
        session=session,
        user_id=user.id,
        artist_name=payload.artistName,
        track_name=payload.trackName,
        add_to_library=payload.addToLibrary,
        add_to_playlist=payload.addToPlaylist,
        playlist_public_id=payload.playlistPublicId,
    )
    if a_result.is_not_ok():
        logger.error(f"Error starting download from search. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return a_result.result()


@router.post("/stream")
async def start_stream(request: Request, payload: StartStreamRequest) -> StartStreamResponse:
    """Play a song or video that is not stored yet: download it first and hear it meanwhile."""
    user = AuthMiddleware.get_current_user(request=request)
    if user.is_not_ok():
        logger.error(f"Error authenticating live playback. {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())
    result = await DownloadPlayback.start_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=user.result().id,
        media_public_id=payload.mediaPublicId,
        add_to_library=user.result().auto_add_downloads_to_library,
    )
    if result.is_not_ok():
        logger.error(f"Error starting live playback. {result.info()}")
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()


@router.get("/stream/{download_public_id}")
async def wait_for_stream(download_public_id: str) -> DownloadStreamResponse:
    """Wait a moment for the audio to become playable; ask again while it is preparing."""
    result = await DownloadPlayback.wait_ready_async(download_public_id=download_public_id)
    if result.is_not_ok():
        logger.error(f"Error preparing live playback. {result.info()}")
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()


@public_router.get("/stream/{download_public_id}/audio")
async def get_stream_audio(request: Request, download_public_id: str) -> StreamingResponse:
    """Play a download while it is running.

    Media players send no credentials, so like the stored files in the public bucket this is
    protected by an unguessable id only.
    """
    result = await DownloadPlayback.response_async(
        download_public_id=download_public_id, range_header=request.headers.get("range")
    )
    if result.is_not_ok():
        logger.error(f"Error playing a running download. {result.info()}")
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()


@router.get("/downloads")
async def get_downloads(request: Request, include_cancelled: bool = False) -> DownloadsResponse:
    """Get all downloads for the current user."""

    session = DBSessionMiddleware.get_session(request=request)

    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request=request)
    if a_result_user.is_not_ok():
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    user: UserRow = a_result_user.result()

    a_result: Result[DownloadsResponse] = await Downloader.get_downloads_async(
        session=session, user_id=user.id, include_cancelled=include_cancelled
    )
    if a_result.is_not_ok():
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return a_result.result()


@router.post("/downloads/{public_id}/retry")
async def retry_download(request: Request, public_id: str) -> OkResponse:
    """Reset a failed download and re-queue it for retry."""

    session = DBSessionMiddleware.get_session(request=request)

    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request=request)
    if a_result_user.is_not_ok():
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    user: UserRow = a_result_user.result()

    a_result: Result[bool] = await Downloader.retry_download_async(
        session=session, user_id=user.id, public_id=public_id
    )
    if a_result.is_not_ok():
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return OkResponse()


@router.get("/downloads/{public_id}/seen")
async def mark_download_seen(request: Request, public_id: str) -> OkResponse:
    """Mark a download as seen (delete the download group)."""

    session = DBSessionMiddleware.get_session(request=request)

    a_result_user: Result[UserRow] = AuthMiddleware.get_current_user(request=request)
    if a_result_user.is_not_ok():
        raise HTTPException(
            status_code=a_result_user.get_http_code(), detail=a_result_user.message()
        )

    user: UserRow = a_result_user.result()

    a_result: Result[bool] = await Downloader.mark_download_seen_async(
        session=session, user_id=user.id, public_id=public_id
    )
    if a_result.is_not_ok():
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return OkResponse()


@router.post("/downloads/{public_id}/cancel")
async def cancel_download(request: Request, public_id: str) -> OkResponse:
    """Stop an active download and retain its history entry."""
    user = AuthMiddleware.get_current_user(request=request)
    if user.is_not_ok():
        logger.error(f"Error authenticating download cancellation. {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())
    result = await Downloader.cancel_download_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=user.result().id,
        public_id=public_id,
    )
    if result.is_not_ok():
        logger.error(f"Error cancelling download. {result.info()}")
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()


@router.delete("/downloads/{public_id}")
async def delete_download(request: Request, public_id: str) -> OkResponse:
    """Delete a terminal download file and hide its history entry."""
    user = AuthMiddleware.get_current_user(request=request)
    if user.is_not_ok():
        logger.error(f"Error authenticating download deletion. {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())
    result = await Downloader.delete_download_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=user.result().id,
        public_id=public_id,
    )
    if result.is_not_ok():
        logger.error(f"Error deleting download. {result.info()}")
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()


@router.get("/browse")
async def browse_downloads(
    request: Request,
    page: int = Query(default=0, ge=0, le=100000),
    status: Literal["all", "active", "completed", "failed"] = "all",
    kind: Literal["all", "album", "playlist"] = "all",
    q: str = Query(default="", max_length=200),
) -> DownloadBrowseResponse:
    """Browse a bounded page; counts describe the complete download history."""
    user = AuthMiddleware.get_current_user(request=request)
    if user.is_not_ok():
        logger.error(f"Download browsing authentication failed: {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())
    result = await DownloadBrowser.page_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=user.result().id,
        page=page,
        status=status,
        kind=kind,
        query=q.strip(),
    )
    if result.is_not_ok():
        logger.error(f"Download browsing failed: {result.info()}")
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()


@router.get("/groups/{public_id}/items")
async def browse_download_group_items(
    request: Request,
    public_id: str,
    offset: int = Query(default=0, ge=0, le=10000000),
    status: Literal["all", "active", "completed", "failed"] = "all",
    q: str = Query(default="", max_length=200),
) -> DownloadItemsPageResponse:
    """Load one track page without expanding the rest of the history."""
    user = AuthMiddleware.get_current_user(request=request)
    if user.is_not_ok():
        logger.error(f"Download item authentication failed: {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())
    result = await DownloadBrowser.items_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=user.result().id,
        public_id=public_id,
        offset=offset,
        status=status,
        query=q.strip(),
    )
    if result.is_not_ok():
        logger.error(f"Download items failed: {result.info()}")
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()


@router.post("/groups/{public_id}/{action}")
async def manage_download_group(
    request: Request, public_id: str, action: Literal["retry", "delete", "library", "cancel"]
) -> OkResponse:
    """Manage a complete download group, including its library membership."""
    user = AuthMiddleware.get_current_user(request=request)
    if user.is_not_ok():
        logger.error(f"Download group action authentication failed: {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())
    result = await DownloadBrowser.group_action_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=user.result().id,
        public_id=public_id,
        action=action,
    )
    if result.is_not_ok():
        logger.error(f"Download group action failed: {result.info()}")
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()
