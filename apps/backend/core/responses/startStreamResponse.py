from pydantic import BaseModel


class StartStreamResponse(BaseModel):
    """The download that the requested song will be heard from."""

    downloadPublicId: str
