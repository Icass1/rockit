from dataclasses import dataclass


@dataclass(frozen=True)
class TrackPlacement:
    """Where a stored track belongs inside an album."""

    track_id: int
    track_number: int
    disc_number: int
