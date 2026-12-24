from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints


class LibraryFolderRequest(BaseModel):
    """Everything editable about a folder, both to create one and to update it."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    parentPublicId: str | None = None
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
