from typing import Literal

from pydantic import BaseModel


class NavigationPinResponse(BaseModel):
    type: Literal["artist", "album", "playlist"]
    publicId: str
    name: str
    imageUrl: str | None
    url: str
    builtinKey: str | None = None


class NavigationPinsResponse(BaseModel):
    pins: list[NavigationPinResponse]


class NavigationPinsChangedMessage(BaseModel):
    type: Literal["navigation_pins_changed"] = "navigation_pins_changed"
    pins: list[NavigationPinResponse]
