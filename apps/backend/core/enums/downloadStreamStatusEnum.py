from enum import StrEnum


class DownloadStreamStatusEnum(StrEnum):
    ACTIVE = "active"
    COMPLETE = "complete"
    ABORTED = "aborted"
