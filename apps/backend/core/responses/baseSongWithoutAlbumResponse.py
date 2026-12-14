from collections.abc import Sequence
from typing import Literal

from pydantic import BaseModel

from core.responses.audioLoudnessResponse import AudioLoudnessResponse
from core.responses.baseArtistResponse import BaseArtistResponse


class BaseSongWithoutAlbumResponse(BaseModel):
    """Base response model for an album's song information."""

    type: Literal["song"] = "song"
    explicit: bool | None = None
    explicitSource: str | None = None
    genre: str | None = None
    provider: str
    publicId: str
    providerUrl: str
    name: str
    artists: Sequence[BaseArtistResponse]
    audioUrl: str | None
    downloaded: bool
    imageUrl: str
    dominantColor: str
    duration_ms: int
    discNumber: int
    trackNumber: int
    loudness: AudioLoudnessResponse | None = None
