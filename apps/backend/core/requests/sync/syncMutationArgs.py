"""Arguments of the mutations registered with the sync engine."""

from pydantic import BaseModel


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
