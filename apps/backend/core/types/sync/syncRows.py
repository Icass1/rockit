"""Row shapes of the tables the sync engine keeps on every client.

Each table is a map from a public identifier to one of these rows. A ``null`` value
in a change deletes the row. Clients validate a row with its table's schema.
"""

from datetime import datetime

from core.baseModel import BaseModel
from core.enums.mediaTypeEnum import MediaTypeName
from core.responses.baseAlbumWithoutSongsResponse import BaseAlbumWithoutSongsResponse
from core.responses.basePlaylistWithoutMediasResponse import (
    BasePlaylistWithoutMediasResponse,
)
from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from core.responses.baseStationResponse import BaseStationResponse
from core.responses.baseVideoResponse import BaseVideoResponse


class SyncLibraryRow(BaseModel):
    """One media in the user's library; the media itself lives in another table."""

    publicId: str
    type: MediaTypeName
    addedAt: datetime


class SyncLikeRow(BaseModel):
    """One media the user likes; the media itself lives in the ``media`` table."""

    publicId: str
    addedAt: datetime


class SyncCollectionEntry(BaseModel):
    """A direct child of an album or playlist, in order."""

    publicId: str
    type: MediaTypeName
    addedAt: datetime


class SyncCollectionRow(BaseModel):
    """An album or playlist with the ordered identifiers of its children."""

    publicId: str
    summary: BaseAlbumWithoutSongsResponse | BasePlaylistWithoutMediasResponse
    entries: list[SyncCollectionEntry]


class SyncMediaRow(BaseModel):
    """A playable media item."""

    publicId: str
    media: BaseSongWithAlbumResponse | BaseVideoResponse | BaseStationResponse
