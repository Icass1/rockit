from pydantic import BaseModel


class LibraryFolderLinkResponse(BaseModel):
    token: str | None
