from fastapi import APIRouter, Depends, HTTPException, Query, Request

from core.enums.mediaTypeEnum import MediaTypeName
from core.framework.user.librarySearch import LibrarySearch
from core.middlewares.authMiddleware import AuthMiddleware
from core.middlewares.dbSessionMiddleware import DBSessionMiddleware
from core.models.librarySearch import LibrarySearchSort
from core.responses.libraryMediaSearchResponse import LibraryMediaSearchResponse
from core.responses.librarySongSearchResponse import LibrarySongSearchResponse
from logger import getLogger

logger = getLogger(__name__)
router = APIRouter(
    prefix="/user/library",
    tags=["Core", "Library"],
    dependencies=[Depends(AuthMiddleware.auth_dependency)],
)


@router.get("/medias/search")
async def search_library_medias_async(
    request: Request,
    query: str = Query(min_length=1, max_length=200),
    media_type: MediaTypeName | None = Query(default=None),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    sort: LibrarySearchSort = Query(default="relevance"),
) -> LibraryMediaSearchResponse:
    """Search media of any type saved directly or reachable through Library collections."""
    user = AuthMiddleware.get_current_user(request=request)
    if user.is_not_ok():
        logger.error(f"Library search authentication failed: {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())
    result = await LibrarySearch.medias_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=user.result().id,
        query=query,
        media_type=media_type,
        offset=offset,
        limit=limit,
        sort=sort,
    )
    if result.is_not_ok():
        logger.error(f"Library search request failed: {result.info()}")
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()


@router.get("/songs/search")
async def search_library_songs_async(
    request: Request,
    query: str = Query(min_length=1, max_length=200),
    offset: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=100),
    sort: LibrarySearchSort = Query(default="relevance"),
) -> LibrarySongSearchResponse:
    """Search only songs. Kept for installed mobile apps; clients use /medias/search."""
    user = AuthMiddleware.get_current_user(request=request)
    if user.is_not_ok():
        logger.error(f"Library search authentication failed: {user.info()}")
        raise HTTPException(status_code=user.get_http_code(), detail=user.message())
    result = await LibrarySearch.songs_async(
        session=DBSessionMiddleware.get_session(request=request),
        user_id=user.result().id,
        query=query,
        offset=offset,
        limit=limit,
        sort=sort,
    )
    if result.is_not_ok():
        logger.error(f"Library search request failed: {result.info()}")
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()
