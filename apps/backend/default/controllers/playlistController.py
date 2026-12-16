from logging import Logger

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from core.middlewares.authMiddleware import AuthMiddleware
from core.middlewares.dbSessionMiddleware import DBSessionMiddleware
from core.responses.basePlaylistWithMediasResponse import (
    BasePlaylistWithMediasResponse,
)
from core.responses.okResponse import OkResponse
from default.framework.models.playlist import (
    PlaylistMediaAddModel,
)
from default.framework.playlist import Playlist
from default.framework.playlistImage import MAX_PLAYLIST_IMAGE_BYTES, PlaylistImage
from default.requests.addMediaToPlaylistRequest import AddMediaToPlaylistRequest
from logger import getLogger
from result import Result

logger: Logger = getLogger(__name__)
router = APIRouter(
    prefix="/default/playlist",
    dependencies=[Depends(dependency=AuthMiddleware.auth_dependency)],
    tags=["Default", "Playlist"],
)


@router.get("/{playlist_public_id}", response_model=BasePlaylistWithMediasResponse)
async def get_default_playlist_async(
    request: Request,
    playlist_public_id: str,
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=200),
    query: str = Query(default="", max_length=200),
) -> BasePlaylistWithMediasResponse:
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    user = AuthMiddleware.get_current_user(request)
    if user.is_not_ok():
        logger.error(f"Error getting user from session. {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())

    result = await Playlist.get_paged_response_async(
        session=session,
        public_id=playlist_public_id,
        user_id=user.result().id,
        offset=offset,
        limit=limit,
        query=query,
    )
    if result.is_not_ok():
        logger.error(f"Error loading default playlist. {result.info()}")
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()


@router.post("/{playlist_public_id}/image", response_model=OkResponse)
async def upload_playlist_image_async(
    request: Request, playlist_public_id: str, file: UploadFile = File(...)
) -> OkResponse:
    user = AuthMiddleware.get_current_user(request=request)
    if user.is_not_ok():
        logger.error("Cannot identify playlist image owner: %s", user.info())
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())
    result = await PlaylistImage.set_playlist_image_async(
        session=DBSessionMiddleware.get_session(request=request),
        playlist_public_id=playlist_public_id,
        user_id=user.result().id,
        data=await file.read(MAX_PLAYLIST_IMAGE_BYTES + 1),
    )
    if result.is_not_ok():
        logger.error("Cannot upload playlist image: %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()


@router.post("/{playlist_public_id}/image/generate", response_model=OkResponse)
async def generate_playlist_image_async(request: Request, playlist_public_id: str) -> OkResponse:
    user = AuthMiddleware.get_current_user(request=request)
    if user.is_not_ok():
        logger.error("Cannot identify playlist image owner: %s", user.info())
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())
    result = await PlaylistImage.set_playlist_image_async(
        session=DBSessionMiddleware.get_session(request=request),
        playlist_public_id=playlist_public_id,
        user_id=user.result().id,
    )
    if result.is_not_ok():
        logger.error("Cannot generate playlist image: %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return OkResponse()


@router.post("/{playlist_public_id}/media", response_model=OkResponse)
async def add_media_to_playlist_async(
    request: Request, playlist_public_id: str, media_request: AddMediaToPlaylistRequest
) -> OkResponse:
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    user = AuthMiddleware.get_current_user(request)
    if user.is_not_ok():
        logger.error(f"Error getting user from session. {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())

    a_result: Result[PlaylistMediaAddModel] = await Playlist.add_media_to_playlist_async(
        session=session,
        playlist_public_id=playlist_public_id,
        user_id=user.result().id,
        media_public_id=media_request.mediaPublicId,
    )
    if a_result.is_not_ok():
        logger.error(f"Error adding media to playlist. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return OkResponse()
