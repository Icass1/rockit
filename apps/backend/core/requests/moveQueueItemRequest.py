from pydantic import Field, field_validator

from core.baseModel import BaseModel
from core.enums.queueTypeEnum import QueueTypeEnum


class MoveQueueItemRequest(BaseModel):
    destinationIndex: int = Field(ge=0)
    queueType: QueueTypeEnum

    @field_validator("queueType", mode="before")
    def convert_string_to_enum(cls, value: str) -> QueueTypeEnum:
        return QueueTypeEnum[value]
