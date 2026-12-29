from pydantic import BaseModel


class LibraryFolderLinkRequest(BaseModel):
    enabled: bool
