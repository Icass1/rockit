from pydantic import BaseModel, field_serializer

from core.enums.queueTypeEnum import QueueTypeEnum
from core.enums.repeatModeEnum import RepeatModeEnum
from core.models.libraryPreferences import LibraryFilter, LibrarySort, LibraryView
from core.models.themePreference import ThemePreference


class SessionResponse(BaseModel):
    showListeningHeatmap: bool = True
    normalizeLoudness: bool = True
    mobileStartInLibrary: bool = False
    theme: ThemePreference = "dark"
    libraryView: LibraryView = "masonry"
    librarySort: LibrarySort = "default"
    libraryFilter: LibraryFilter = "all"
    username: str
    image: str
    admin: bool
    queueType: QueueTypeEnum
    repeatMode: RepeatModeEnum
    currentTimeMs: int | None
    volume: float = 1
    autoAddToLibrary: bool = False

    @field_serializer("queueType")
    def serialize_queue_type(self, queue_type: QueueTypeEnum) -> str:
        return queue_type.name

    @field_serializer("repeatMode")
    def serialize_repeat_mode(self, repeat_mode: RepeatModeEnum) -> str:
        return repeat_mode.name
