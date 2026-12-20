from pydantic import BaseModel, field_serializer

from core.enums.queueTypeEnum import QueueTypeEnum
from core.enums.repeatModeEnum import RepeatModeEnum
from core.models.themePreference import ThemePreference


class UserSettingsResponse(BaseModel):
    showListeningHeatmap: bool = True
    normalizeLoudness: bool = True
    mobileStartInLibrary: bool = False
    theme: ThemePreference = "dark"
    username: str
    lang: str
    crossfade: int
    volume: float = 1
    queueType: QueueTypeEnum
    repeatMode: RepeatModeEnum

    @field_serializer("queueType")
    def serialize_queue_type(self, queue_type: QueueTypeEnum) -> str:
        return queue_type.name

    @field_serializer("repeatMode")
    def serialize_repeat_mode(
        self,
        repeat_mode: RepeatModeEnum,
    ) -> str:
        return repeat_mode.name
