from pydantic import BaseModel


class SpotifyPreviewResponse(BaseModel):
    previewUrl: str | None
