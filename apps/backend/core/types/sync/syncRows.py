"""Row shapes of the tables the sync engine keeps on every client.

Each table is a map from a public identifier to one of these rows. A ``null`` value
in a change deletes the row. Clients validate a row with its table's schema.
"""

from datetime import datetime
from typing import Literal

from core.baseModel import BaseModel
from core.enums.mediaTypeEnum import MediaTypeName
from core.responses.audioLoudnessResponse import AudioLoudnessResponse
from core.responses.baseAlbumWithoutSongsResponse import BaseAlbumWithoutSongsResponse
from core.responses.basePlaylistWithoutMediasResponse import (
    BasePlaylistWithoutMediasResponse,
)
from core.responses.baseStationResponse import BaseStationResponse


class SyncLibraryRow(BaseModel):
    """One media in the user's library; the media itself lives in another table."""

    publicId: str
    type: MediaTypeName
    addedAt: datetime


class SyncLikeRow(BaseModel):
    """One media the user likes; the media itself lives in the ``media`` table."""

    publicId: str
    addedAt: datetime


BookmarkModeName = Literal["NOTHING", "AUTOSKIP", "REPEAT_FROM_BEGINNING", "PREVIOUS_BOOKMARK"]


class SyncBookmarkRow(BaseModel):
    """One of the user's bookmarks: a labelled point in a song or video.

    Bookmarks in ``NOTHING`` mode split their media into queue sections, so clients
    build queues from these rows without asking the server.
    """

    publicId: str
    mediaPublicId: str
    # Seconds from the start of the media.
    timestamp: float
    description: str | None
    mode: BookmarkModeName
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


class SyncSongMedia(BaseModel):
    """A song as the ``media`` table keeps it: its album and artists are ids of their rows.

    Every field of ``BaseSongWithAlbumResponse`` except ``album`` and ``artists``,
    which clients rebuild from the ``albums`` and ``artists`` tables. A song
    without an album has no ``albumPublicId``.
    """

    type: Literal["song"] = "song"
    explicit: bool | None = None
    explicitSource: str | None = None
    genre: str | None = None
    provider: str
    publicId: str
    providerUrl: str
    name: str
    albumPublicId: str | None
    artistPublicIds: list[str]
    audioUrl: str | None
    downloaded: bool
    imageUrl: str
    dominantColor: str
    duration_ms: int
    discNumber: int
    trackNumber: int
    loudness: AudioLoudnessResponse | None = None


class SyncVideoMedia(BaseModel):
    """A video as the ``media`` table keeps it: its artists are ids of ``artists`` rows."""

    type: Literal["video"] = "video"
    genre: str | None = None
    provider: str
    publicId: str
    providerUrl: str
    name: str
    videoUrl: str | None = None
    audioUrl: str | None = None
    imageUrl: str
    dominantColor: str
    duration_ms: int | None
    artistPublicIds: list[str]
    downloaded: bool
    loudness: AudioLoudnessResponse | None = None


class SyncMediaRow(BaseModel):
    """A playable media item."""

    publicId: str
    media: SyncSongMedia | SyncVideoMedia | BaseStationResponse


class SyncAlbumRow(BaseModel):
    """The album of synced songs, shared by all of them; its artists are ids of ``artists`` rows.

    Not the album as a collection: that one, with its entries, lives in
    ``collections`` when the user holds the album itself.
    """

    type: Literal["album"] = "album"
    genre: str | None = None
    provider: str
    publicId: str
    url: str
    providerUrl: str
    name: str
    artistPublicIds: list[str]
    releaseDate: str
    imageUrl: str
    dominantColor: str
    undownloadedCount: int = 0
