from typing import Literal

from pydantic import BaseModel


class MediaLoudnessInfo(BaseModel):
    """Loudness of a song's stored file as the media information dialog shows it.

    pending: not measured yet; silent: nothing to normalize; failed: every attempt
    failed; disabled: the server does not analyze loudness.
    """

    status: Literal["ready", "pending", "silent", "failed", "disabled"]
    integratedLufs: float | None = None
    truePeakDbtp: float | None = None
