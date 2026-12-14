from sqlalchemy import ForeignKey, Index, Integer
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreAlbumArtistRow(CoreBase):
    """Artist credit of a album, in display order."""

    __tablename__ = "album_artist"
    __table_args__ = (
        Index("ix_core_album_artist_artist", "artist_id"),
        {"schema": "core", "extend_existing": True},
    )

    album_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.album.id", ondelete="CASCADE"), primary_key=True
    )
    artist_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.artist.id", ondelete="CASCADE"), primary_key=True
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)

    def __init__(self, album_id: int, artist_id: int, position: int) -> None:
        kwargs: dict[str, int] = {}
        kwargs["album_id"] = album_id
        kwargs["artist_id"] = artist_id
        kwargs["position"] = position
        for k, v in kwargs.items():
            setattr(self, k, v)
