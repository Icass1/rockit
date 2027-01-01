from typing import Literal

from pydantic import BaseModel


class DownloadStreamResponse(BaseModel):
    """Whether a running download can be heard yet."""

    # Only the audio of a complete download can be played from any position.
    status: Literal["preparing", "live", "complete", "failed"]
