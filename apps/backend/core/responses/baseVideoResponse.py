from typing import Literal

from pydantic import BaseModel

from constants import DEFAULT_VIDEO_ASPECT_RATIO
from core.responses.audioLoudnessResponse import AudioLoudnessResponse
from core.responses.baseArtistResponse import BaseArtistResponse


class BaseVideoResponse(BaseModel):
    """Base response model for video information."""

    type: Literal["video"] = "video"
    genre: str | None = None
    provider: str
    publicId: str
    providerUrl: str
    name: str
    videoUrl: str | None = None
    audioUrl: str | None = None
    imageUrl: str
    dominantColor: str
    duration_ms: int | None
    artists: list[BaseArtistResponse]
    downloaded: bool
    # Measured loudness of the stored file; None until measured or when not stored.
    loudness: AudioLoudnessResponse | None = None
    # Displayed width / height.
    aspectRatio: float = DEFAULT_VIDEO_ASPECT_RATIO
