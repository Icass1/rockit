from pydantic import BaseModel, Field


class LibraryFolderSelectionRequest(BaseModel):
    mediaPublicIds: list[str] = Field(min_length=1, max_length=10000)
    folderPublicId: str | None
