from pydantic import BaseModel


class StartStreamRequest(BaseModel):
    """A song to hear while it is being downloaded."""

    mediaPublicId: str
