from typing import Literal

LibraryView = Literal["masonry", "grid"]
LibrarySort = Literal["default", "asc", "desc", "recent"]
LibraryFilter = Literal[
    "all", "albums", "playlists", "songs", "videos", "stations", "shared", "offline"
]
