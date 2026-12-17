"""Arguments of the mutations registered with the sync engine."""

from typing import Literal

from pydantic import BaseModel

from core.types.sync.syncRows import BookmarkModeName


class SyncPlaylistRenameArgs(BaseModel):
    """Arguments of ``playlist.rename``."""

    publicId: str
    name: str


class SyncPlaylistCreateArgs(BaseModel):
    """Arguments of ``playlist.create``.

    The client picks the new playlist's public id, so the row it shows at once keeps
    its key when the server confirms it.
    """

    publicId: str
    name: str


class SyncPlaylistMediaArgs(BaseModel):
    """Arguments of ``playlist.addMedia`` and ``playlist.removeMedia``."""

    playlistPublicId: str
    mediaPublicId: str


class SyncPlaylistDeleteArgs(BaseModel):
    """Arguments of ``playlist.delete``."""

    publicId: str


class SyncPlaylistReorderArgs(BaseModel):
    """Arguments of ``playlist.reorder``.

    The entry moves before another entry, or to the end when that is None. A
    neighbor rather than an index keeps its meaning when other edits land first,
    and when the user hides entries that other users still see.
    """

    playlistPublicId: str
    mediaPublicId: str
    beforeMediaPublicId: str | None


class SyncPlaylistSetDisabledArgs(BaseModel):
    """Arguments of ``playlist.setDisabled``: hide an entry from the user, or show it again."""

    playlistPublicId: str
    mediaPublicId: str
    disabled: bool


class SyncPlaylistAddContributorArgs(BaseModel):
    """Arguments of ``playlist.addContributor``; a contributor already there gets the new role."""

    playlistPublicId: str
    userPublicId: str
    role: Literal["EDITOR", "VIEWER"]


class SyncPlaylistRemoveContributorArgs(BaseModel):
    """Arguments of ``playlist.removeContributor``."""

    playlistPublicId: str
    userPublicId: str


class SyncLibraryMediaArgs(BaseModel):
    """Arguments of ``library.add`` and ``library.remove``."""

    mediaPublicId: str


class SyncLikeMediaArgs(BaseModel):
    """Arguments of ``like.add`` and ``like.remove``: one media, or every song of an album."""

    mediaPublicIds: list[str]


class SyncBookmarkAddArgs(BaseModel):
    """Arguments of ``bookmark.add``.

    The client picks the bookmark's public id, so the row it shows at once keeps its
    key when the server confirms it.
    """

    publicId: str
    mediaPublicId: str
    # Seconds from the start of the media.
    timestamp: float
    description: str | None
    mode: BookmarkModeName


class SyncBookmarkUpdateArgs(BaseModel):
    """Arguments of ``bookmark.update``; a field left None keeps its value."""

    publicId: str
    timestamp: float | None = None
    description: str | None = None
    mode: BookmarkModeName | None = None


class SyncBookmarkRemoveArgs(BaseModel):
    """Arguments of ``bookmark.remove``."""

    publicId: str
