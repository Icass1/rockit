from typing import Literal

from pydantic import BaseModel, Field

from core.responses.mediaLoudnessInfo import MediaLoudnessInfo


class AudioStreamInfo(BaseModel):
    codec: str | None = None
    profile: str | None = None
    sampleRateHz: int | None = None
    bitrateBps: int | None = None
    bitDepth: int | None = None
    channels: int | None = None
    channelLayout: str | None = None
    lossless: bool | None = None
    language: str | None = None


class VideoStreamInfo(BaseModel):
    codec: str | None = None
    profile: str | None = None
    width: int | None = None
    height: int | None = None
    frameRate: float | None = None
    bitrateBps: int | None = None
    bitDepth: int | None = None
    pixelFormat: str | None = None
    aspectRatio: str | None = None
    colorSpace: str | None = None
    colorTransfer: str | None = None
    colorPrimaries: str | None = None


class MediaInfoResponse(BaseModel):
    """Specifications of the stored file, never estimates of its original source."""

    status: Literal["ready", "unavailable", "error"] = "unavailable"
    container: str | None = None
    sizeBytes: int | None = None
    durationMs: int | None = None
    bitrateBps: int | None = None
    audioStreams: list[AudioStreamInfo] = Field(default_factory=list[AudioStreamInfo])
    videoStreams: list[VideoStreamInfo] = Field(default_factory=list[VideoStreamInfo])
    # Songs and videos with a stored file only; read fresh, never from the inspection cache.
    loudness: MediaLoudnessInfo | None = None
