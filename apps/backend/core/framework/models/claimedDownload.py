from dataclasses import dataclass


@dataclass(frozen=True)
class ClaimedDownload:
    """A queued download owned by this downloader process until its lease ends."""

    download_id: int
    download_public_id: str
    download_group_id: int
    user_id: int
    media_public_id: str
    provider_id: int
    retry_count: int
    replace_existing: bool
    play_requested: bool
