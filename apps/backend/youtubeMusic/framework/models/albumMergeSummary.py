from dataclasses import dataclass


@dataclass
class AlbumMergeSummary:
    """What merging duplicate albums changed."""

    albums_checked: int = 0
    tracks_moved: int = 0
    albums_removed: int = 0
    albums_failed: int = 0
