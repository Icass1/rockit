from pydantic import BaseModel

from core.responses.baseAlbumWithoutSongsResponse import BaseAlbumWithoutSongsResponse
from core.responses.baseArtistResponse import BaseArtistResponse
from core.responses.basePlaylistWithoutMediasResponse import BasePlaylistWithoutMediasResponse
from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from core.responses.baseStationResponse import BaseStationResponse
from core.responses.baseVideoResponse import BaseVideoResponse


class SharedMediasResponse(BaseModel):
    """Everything friends sent to the user, newest first and without repeats."""

    medias: list[
        BaseAlbumWithoutSongsResponse
        | BaseArtistResponse
        | BasePlaylistWithoutMediasResponse
        | BaseSongWithAlbumResponse
        | BaseVideoResponse
        | BaseStationResponse
    ]
