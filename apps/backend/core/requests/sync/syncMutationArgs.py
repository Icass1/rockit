"""Arguments of the mutations registered with the sync engine."""

from pydantic import BaseModel


class SyncPlaylistRenameArgs(BaseModel):
    """Arguments of ``playlist.rename``."""

    publicId: str
    name: str
