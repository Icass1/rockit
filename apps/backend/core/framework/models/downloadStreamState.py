from dataclasses import dataclass


@dataclass(frozen=True)
class DownloadStreamState:
    """What a listener can currently hear of one download."""

    status_key: int
    media_public_id: str
    stream_public_id: str | None
    stream_status: str | None
    part_count: int
