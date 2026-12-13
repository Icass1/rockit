"""Optional provider metadata, fetched separately from core browse data."""

from typing import Any, Literal

from pydantic import BaseModel, Field


class MediaDetailsResponse(BaseModel):
    status: Literal["ready", "unavailable", "error"] = "unavailable"
    details: dict[str, Any] = Field(default_factory=dict[str, Any])
