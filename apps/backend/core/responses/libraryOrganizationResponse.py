from typing import Annotated, Literal

from pydantic import BaseModel, Field, StringConstraints, model_validator

KEY_PATTERN = r"^[a-zA-Z0-9_-]{1,80}$"


class LibraryFolderResponse(BaseModel):
    id: str = Field(pattern=KEY_PATTERN)
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    parentId: str | None = Field(default=None, pattern=KEY_PATTERN)
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")


class LibraryOrganizationResponse(BaseModel):
    revision: int = Field(default=0, ge=0)
    view: Literal["masonry", "grid", "folders"] = "masonry"
    sort: Literal["default", "asc", "desc", "recent"] = "default"
    filter: Literal[
        "all", "albums", "playlists", "songs", "videos", "stations", "shared", "offline"
    ] = "all"
    folders: list[LibraryFolderResponse] = Field(default=[], max_length=500)
    locations: dict[str, str] = Field(default={}, max_length=20000)

    @model_validator(mode="after")
    def validate_tree(self) -> "LibraryOrganizationResponse":
        parents = {folder.id: folder.parentId for folder in self.folders}
        if len(parents) != len(self.folders):
            raise ValueError("Duplicate folder identifier")
        visited: set[str] = set()
        for folder in self.folders:
            path: set[str] = set()
            node: str | None = folder.id
            while node is not None and node not in visited:
                if node in path or node not in parents:
                    raise ValueError("Invalid folder tree")
                path.add(node)
                node = parents[node]
            visited.update(path)
        if not set(self.locations.values()).issubset(parents):
            raise ValueError("Unknown destination folder")
        return self
