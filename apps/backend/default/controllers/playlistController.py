from logging import Logger

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.user import UserRow
from core.framework.core import Core
from core.framework.media.image import Image
from core.middlewares.authMiddleware import AuthMiddleware
from core.middlewares.dbSessionMiddleware import DBSessionMiddleware
from core.responses.baseArtistResponse import BaseArtistResponse
from core.responses.basePlaylistWithMediasResponse import (
    BasePlaylistWithMediasResponse,
)
from core.responses.okResponse import OkResponse
from default.framework.default import Default
from default.framework.models.playlist import (
    PlaylistContributorAddModel,
    PlaylistMediaAddModel,
    PlaylistModel,
)
from default.framework.playlist import Playlist
from default.framework.playlistImage import MAX_PLAYLIST_IMAGE_BYTES, PlaylistImage
from default.requests.addContributorRequest import AddContributorRequest
from default.requests.addMediaToPlaylistRequest import AddMediaToPlaylistRequest
from default.requests.createPlaylistRequest import CreatePlaylistRequest
from default.requests.updatePlaylistRequest import UpdatePlaylistRequest
from default.responses.userPlaylistsResponse import UserPlaylistsResponse
from logger import getLogger
from result import Result, ResultCode


async def get_playlist_list_response(
    session: AsyncSession,
    playlists: list[PlaylistModel],
) -> Result[list[BasePlaylistWithMediasResponse]]:
    """Build a list of BasePlaylistResponse from PlaylistModels."""

    from core.access.userAccess import UserAccess

    result: list[BasePlaylistWithMediasResponse] = []
    for p in playlists:
        if p.owner_id is None:
            logger.error(f"Playlist {p.public_id} has no owner.")
            raise HTTPException(status_code=404, detail="Playlist owner not found.")
        a_result_owner: Result[UserRow] = await UserAccess.get_user_from_id(
            session=session, user_id=p.owner_id
        )
        if a_result_owner.is_not_ok():
            logger.error(f"Error getting owner for playlist {p.public_id}. {a_result_owner.info()}")
            raise HTTPException(
                status_code=a_result_owner.get_http_code(),
                detail=a_result_owner.message(),
            )

        owner: UserRow = a_result_owner.result()
        owner_name: str = owner.username
        owner_public_id: str = owner.public_id

        a_result_owner_image_url: Result[str] = await Image.get_internal_image_url_async(
            image=owner.image
        )
        if a_result_owner_image_url.is_not_ok():
            logger.error(f"Error getting owner image URL. {a_result_owner_image_url.info()}")
            return Result[list[BasePlaylistWithMediasResponse]].from_result(
                a_result_owner_image_url
            )

        result.append(
            BasePlaylistWithMediasResponse(
                type="playlist",
                description=p.description,
                provider=Default.provider_name,
                publicId=p.public_id,
                url=f"/playlist/{p.public_id}",
                providerUrl="",
                name=p.name,
                medias=[],
                contributors=[],
                imageUrl=p.image_url,
                owner=BaseArtistResponse(
                    provider=Core.provider_name,
                    publicId=owner_public_id,
                    url=f"/user/{owner_public_id}",
                    providerUrl="",
                    name=owner_name,
                    imageUrl=a_result_owner_image_url.result(),
                    dominantColor=owner.image.dominant_color,
                ),
            )
        )
    return Result(code=ResultCode.OK, message="OK", result=result)


logger: Logger = getLogger(__name__)
router = APIRouter(
    prefix="/default/playlist",
    dependencies=[Depends(dependency=AuthMiddleware.auth_dependency)],
    tags=["Default", "Playlist"],
)


@router.post("/create", response_model=BasePlaylistWithMediasResponse)
async def create_playlist_async(
    request: Request, create_request: CreatePlaylistRequest
) -> BasePlaylistWithMediasResponse:
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    user = AuthMiddleware.get_current_user(request)
    if user.is_not_ok():
        logger.error(f"Error getting current user from session. {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())

    a_result: Result[PlaylistModel] = await Playlist.create_playlist_async(
        session=session,
        name=create_request.name,
        owner_id=user.result().id,
        description=create_request.description,
        is_public=create_request.isPublic,
    )
    if a_result.is_not_ok():
        logger.error(f"Error creating playlist. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    playlist: PlaylistModel = a_result.result()

    a_result_image_url: Result[str] = await Image.get_internal_image_url_async(
        image=user.result().image
    )
    if a_result_image_url.is_not_ok():
        logger.error(f"Error getting user image URL. {a_result_image_url.info()}")
        raise HTTPException(
            status_code=a_result_image_url.get_http_code(),
            detail=a_result_image_url.message(),
        )

    return BasePlaylistWithMediasResponse(
        type="playlist",
        description=playlist.description,
        provider=Default.provider_name,
        publicId=playlist.public_id,
        url=f"/playlist/{playlist.public_id}",
        providerUrl="",
        name=playlist.name,
        medias=[],
        contributors=[],
        imageUrl=playlist.image_url,
        owner=BaseArtistResponse(
            provider=Core.provider_name,
            publicId=user.result().public_id,
            url=f"/user/{user.result().public_id}",
            providerUrl="",
            name=user.result().username,
            imageUrl=a_result_image_url.result(),
            dominantColor=user.result().image.dominant_color,
        ),
    )


@router.get("")
async def get_user_playlists_async(
    request: Request,
    owned_only: bool = Query(default=False),
) -> UserPlaylistsResponse:
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    user = AuthMiddleware.get_current_user(request)
    if user.is_not_ok():
        logger.error(f"Error getting user from session. {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())

    a_result: Result[list[PlaylistModel]] = await Playlist.get_user_playlists_async(
        session=session, user_id=user.result().id, owned_only=owned_only
    )
    if a_result.is_not_ok():
        logger.error(f"Error getting playlists. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    playlists: list[PlaylistModel] = a_result.result()
    a_result_list: Result[list[BasePlaylistWithMediasResponse]] = await get_playlist_list_response(
        session=session, playlists=playlists
    )
    if a_result_list.is_not_ok():
        logger.error(f"Error building playlist list response. {a_result_list.info()}")
        raise HTTPException(
            status_code=a_result_list.get_http_code(), detail=a_result_list.message()
        )

    return UserPlaylistsResponse(playlists=a_result_list.result())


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


@router.patch("/{playlist_public_id}", response_model=BasePlaylistWithMediasResponse)
async def update_playlist_async(
    request: Request, playlist_public_id: str, update_request: UpdatePlaylistRequest
) -> BasePlaylistWithMediasResponse:
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    user = AuthMiddleware.get_current_user(request)
    if user.is_not_ok():
        logger.error(f"Error getting user from session. {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())

    a_result: Result[PlaylistModel] = await Playlist.update_playlist_async(
        session=session,
        playlist_public_id=playlist_public_id,
        user_id=user.result().id,
        name=update_request.name,
        description=update_request.description,
        is_public=update_request.isPublic,
    )
    if a_result.is_not_ok():
        logger.error(f"Error updating playlist. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    result = await Playlist.get_paged_response_async(
        session=session, public_id=playlist_public_id, user_id=user.result().id
    )
    if result.is_not_ok():
        logger.error(f"Error loading updated playlist. {result.info()}")
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()


@router.delete("/{playlist_public_id}", response_model=OkResponse)
async def delete_playlist_async(request: Request, playlist_public_id: str) -> OkResponse:
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    user = AuthMiddleware.get_current_user(request)
    if user.is_not_ok():
        logger.error(f"Error getting user from session. {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())

    a_result: Result[bool] = await Playlist.delete_playlist_async(
        session=session, playlist_public_id=playlist_public_id, user_id=user.result().id
    )
    if a_result.is_not_ok():
        logger.error(f"Error deleting playlist. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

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


@router.delete("/{playlist_public_id}/media/{playlist_media_public_id}", response_model=OkResponse)
async def remove_media_from_playlist_async(
    request: Request, playlist_public_id: str, playlist_media_public_id: str
) -> OkResponse:
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    user = AuthMiddleware.get_current_user(request)
    if user.is_not_ok():
        logger.error(f"Error getting user from session. {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())

    from default.framework.playlist import Playlist

    a_result: Result[bool] = await Playlist.remove_media_from_playlist_async(
        session=session,
        playlist_public_id=playlist_public_id,
        media_public_id=playlist_media_public_id,
        user_id=user.result().id,
    )
    if a_result.is_not_ok():
        logger.error(f"Error removing media from playlist. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return OkResponse()


@router.post("/{playlist_public_id}/contributor")
async def add_contributor_async(
    request: Request,
    playlist_public_id: str,
    contributor_request: AddContributorRequest,
) -> OkResponse:

    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    user = AuthMiddleware.get_current_user(request)
    if user.is_not_ok():
        logger.error(f"Error getting user from session. {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())

    a_result: Result[PlaylistContributorAddModel] = await Playlist.add_contributor_async(
        session=session,
        playlist_public_id=playlist_public_id,
        owner_id=user.result().id,
        new_user_public_id=contributor_request.userPublicId,
        role=contributor_request.role,
    )
    if a_result.is_not_ok():
        logger.error(f"Error adding contributor. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return OkResponse()


@router.delete(
    "/{playlist_public_id}/contributor/{target_user_public_id}",
    response_model=OkResponse,
)
async def remove_contributor_async(
    request: Request, playlist_public_id: str, target_user_public_id: str
) -> OkResponse:
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    user = AuthMiddleware.get_current_user(request)
    if user.is_not_ok():
        logger.error(f"Error getting user from session. {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())

    a_result: Result[bool] = await Playlist.remove_contributor_async(
        session=session,
        playlist_public_id=playlist_public_id,
        owner_id=user.result().id,
        target_user_public_id=target_user_public_id,
    )
    if a_result.is_not_ok():
        logger.error(f"Error removing contributor. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return OkResponse()


@router.get(
    "/{playlist_public_id}/media/{playlist_media_public_id}/disable",
    response_model=OkResponse,
)
async def disable_media_async(
    request: Request, playlist_public_id: str, playlist_media_public_id: str
) -> OkResponse:
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    user = AuthMiddleware.get_current_user(request)
    if user.is_not_ok():
        logger.error(f"Error getting user from session. {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())

    a_result: Result[bool] = await Playlist.disable_media_for_user_async(
        session=session,
        playlist_public_id=playlist_public_id,
        user_id=user.result().id,
        playlist_media_public_id=playlist_media_public_id,
    )
    if a_result.is_not_ok():
        logger.error(f"Error disabling media. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return OkResponse()


@router.get(
    "/{playlist_public_id}/media/{playlist_media_public_id}/enable",
    response_model=OkResponse,
)
async def enable_media_async(
    request: Request, playlist_public_id: str, playlist_media_public_id: str
) -> OkResponse:
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    user = AuthMiddleware.get_current_user(request)
    if user.is_not_ok():
        logger.error(f"Error getting user from session. {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())

    a_result: Result[bool] = await Playlist.enable_media_for_user_async(
        session=session,
        playlist_public_id=playlist_public_id,
        user_id=user.result().id,
        playlist_media_public_id=playlist_media_public_id,
    )
    if a_result.is_not_ok():
        logger.error(f"Error enabling media. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return OkResponse()
