from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints


class LibraryFolderRequest(BaseModel):
    """Everything editable about a folder, both to create one and to update it."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    parentPublicId: str | None = None
    # Solid RGB(A), or three RGB(A) stops and a clockwise angle in degrees.
    color: str | None = Field(
        default=None,
        pattern=r"^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?"
        r"((:#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?){2}:([0-9]|[1-9][0-9]|[12][0-9]{2}|3[0-5][0-9]))?$",
    )
