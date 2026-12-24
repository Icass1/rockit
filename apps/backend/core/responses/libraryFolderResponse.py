from pydantic import BaseModel


class LibraryFolderResponse(BaseModel):
    publicId: str
    name: str
    parentPublicId: str | None = None
    color: str | None = None
