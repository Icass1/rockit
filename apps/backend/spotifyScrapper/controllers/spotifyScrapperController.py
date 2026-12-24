from logging import Logger

from fastapi import APIRouter, Depends, HTTPException, Path, Request
from sqlalchemy.ext.asyncio import AsyncSession

from core.middlewares.authMiddleware import AuthMiddleware
from core.middlewares.dbSessionMiddleware import DBSessionMiddleware
from core.responses.baseArtistResponse import BaseArtistResponse
from core.responses.basePlaylistWithMediasResponse import (
    BasePlaylistWithMediasResponse,
)
from logger import getLogger
from result import Result
from spotifyScrapper.framework.spotifyCharts import SpotifyCharts
from spotifyScrapper.framework.spotifyScrapper import SpotifyScrapper
from spotifyScrapper.framework.spotifyScrapperApi import spotify_scrapper_api
from spotifyScrapper.responses.albumResponse import (
    SpotifyScrapperAlbumResponse,
)
from spotifyScrapper.responses.artistResponse import (
    SpotifyScrapperArtistResponse,
)
from spotifyScrapper.responses.songResponse import SpotifyScrapperTrackResponse
from spotifyScrapper.responses.spotifyChartsResponse import (
    SpotifyChartKey,
    SpotifyChartResponse,
    SpotifyChartsResponse,
)
from spotifyScrapper.responses.spotifyPreviewResponse import SpotifyPreviewResponse

logger: Logger = getLogger(name=__name__)
router = APIRouter(
    prefix="/spotify_scrapper",
    tags=["Spotify Scrapper"],
)


@router.get("/charts", dependencies=[Depends(dependency=AuthMiddleware.auth_dependency)])
async def list_spotify_charts(request: Request) -> SpotifyChartsResponse:
    result = await SpotifyCharts.list_async(
        session=DBSessionMiddleware.get_session(request=request)
    )
    if result.is_not_ok():
        logger.warning("Could not list Spotify charts. %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()


@router.get("/charts/{key}", dependencies=[Depends(dependency=AuthMiddleware.auth_dependency)])
async def get_spotify_chart(request: Request, key: SpotifyChartKey) -> SpotifyChartResponse:
    result = await SpotifyCharts.get_async(
        session=DBSessionMiddleware.get_session(request=request), key=key
    )
    if result.is_not_ok():
        logger.warning("Could not read Spotify chart. %s", result.info())
        raise HTTPException(status_code=result.get_http_code(), detail=result.message())
    return result.result()


@router.get("/album/{spotify_id}")
async def get_spotify_scrapper_album_async(
    request: Request, spotify_id: str
) -> SpotifyScrapperAlbumResponse:
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    a_result_album: Result[SpotifyScrapperAlbumResponse] = await SpotifyScrapper.get_album_async(
        session=session, spotify_id=spotify_id
    )
    if a_result_album.is_not_ok():
        logger.error(f"Error getting album. {a_result_album.info()}")
        raise HTTPException(
            status_code=a_result_album.get_http_code(), detail=a_result_album.message()
        )

    return a_result_album.result()


@router.get("/track/{spotify_id}")
async def get_spotify_scrapper_track_async(
    request: Request, spotify_id: str
) -> SpotifyScrapperTrackResponse:
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    a_result: Result[SpotifyScrapperTrackResponse] = await SpotifyScrapper.get_track_async(
        session=session, spotify_id=spotify_id
    )
    if a_result.is_not_ok():
        logger.error(f"Error getting song. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return a_result.result()


@router.get("/artist/{spotify_id}")
async def get_spotify_scrapper_artist_async(
    request: Request, spotify_id: str
) -> BaseArtistResponse:
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    a_result: Result[SpotifyScrapperArtistResponse] = await SpotifyScrapper.get_artist_async(
        session=session, spotify_id=spotify_id
    )
    if a_result.is_not_ok():
        logger.error(f"Error getting artist. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return a_result.result()


@router.get("/playlist/{spotify_id}")
async def get_spotify_scrapper_playlist_async(
    request: Request, spotify_id: str
) -> BasePlaylistWithMediasResponse:
    session: AsyncSession = DBSessionMiddleware.get_session(request=request)
    a_result: Result[
        BasePlaylistWithMediasResponse
    ] = await SpotifyScrapper.get_playlist_with_medias_async(session=session, spotify_id=spotify_id)
    if a_result.is_not_ok():
        logger.error(f"Error getting playlist. {a_result.info()}")
        raise HTTPException(status_code=a_result.get_http_code(), detail=a_result.message())

    return a_result.result()


@router.get(
    "/preview/{spotify_id}", dependencies=[Depends(dependency=AuthMiddleware.auth_dependency)]
)
async def get_spotify_preview(
    spotify_id: str = Path(pattern=r"^[A-Za-z0-9]{22}$"),
) -> SpotifyPreviewResponse:
    result = await spotify_scrapper_api.preview_async(spotify_id=spotify_id)
    if result.is_not_ok():
        logger.warning("Skipping Spotify preview. %s", result.info())
        return SpotifyPreviewResponse(previewUrl=None)
    return result.result()
