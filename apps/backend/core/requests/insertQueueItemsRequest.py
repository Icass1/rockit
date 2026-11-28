from typing import Literal, Self

from pydantic import Field, model_validator

from core.baseModel import BaseModel
from core.models.queueTimeBounds import QueueTimeBounds


class InsertQueueItemsRequest(BaseModel):
    mediaPublicIds: list[str] = Field(min_length=1)
    listPublicId: str | None = None
    position: Literal["TOP", "NEXT", "RANDOM", "END"]
    timeBounds: list[QueueTimeBounds] | None = None

    @model_validator(mode="after")
    def validate_time_bounds_count(self) -> Self:
        if self.timeBounds is not None and len(self.timeBounds) != len(self.mediaPublicIds):
            raise ValueError("Queue time bounds must match media occurrences")
        return self
