from pydantic import BaseModel

from core.responses.baseAlbumWithoutSongsResponse import BaseAlbumWithoutSongsResponse
from core.responses.basePlaylistWithoutMediasResponse import BasePlaylistWithoutMediasResponse
from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from core.responses.baseStationResponse import BaseStationResponse
from core.responses.baseVideoResponse import BaseVideoResponse


class LibraryMediaSearchResponse(BaseModel):
    medias: list[
        BaseAlbumWithoutSongsResponse
        | BasePlaylistWithoutMediasResponse
        | BaseSongWithAlbumResponse
        | BaseVideoResponse
        | BaseStationResponse
    ]
    total: int
    offset: int
    limit: int
    hasMore: bool
