from typing import Literal

from pydantic import Field

from core.baseModel import BaseModel


class InsertQueueItemsRequest(BaseModel):
    mediaPublicIds: list[str] = Field(min_length=1)
    listPublicId: str | None = None
    position: Literal["TOP", "NEXT", "RANDOM", "END"]
