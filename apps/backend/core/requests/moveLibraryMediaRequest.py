from pydantic import BaseModel


class MoveLibraryMediaRequest(BaseModel):
    # Null moves the media back to the library's top level.
    folderPublicId: str | None
