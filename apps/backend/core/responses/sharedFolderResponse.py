from pydantic import BaseModel

from core.responses.friend.sharedMediasResponse import SharedMediasResponse


class SharedFolderResponse(BaseModel):
    name: str
    color: str | None
    contents: SharedMediasResponse
