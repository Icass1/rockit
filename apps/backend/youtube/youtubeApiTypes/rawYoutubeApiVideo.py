from typing import Any

from pydantic import BaseModel


class RawYoutubeVideo(BaseModel):
    kind: str | None = None
    etag: str | None = None
    id: str | None = None
    snippet: dict[str, Any] | None = None
    contentDetails: dict[str, Any] | None = None
    statistics: dict[str, Any] | None = None
    player: dict[str, Any] | None = None

    @classmethod
    def from_dict(cls, obj: object) -> "RawYoutubeVideo":
        return cls.model_validate(obj)

    @property
    def aspect_ratio(self) -> float | None:
        """Width / height of the video. YouTube fits the player into the requested
        maximum size, so its shape is the video's; the thumbnails are always 4:3."""
        player: dict[str, Any] = self.player or {}
        try:
            width, height = int(player["embedWidth"]), int(player["embedHeight"])
        except (KeyError, TypeError, ValueError):
            return None
        return width / height if width > 0 and height > 0 else None
