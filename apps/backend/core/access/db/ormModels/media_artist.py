from sqlalchemy import ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreMediaArtistRow(CoreBase):
    __tablename__ = "media_artist"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    media_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.media.id", ondelete="CASCADE"), primary_key=True, nullable=False
    )
    artist_key: Mapped[str] = mapped_column(
        String,
        ForeignKey("core.artist.source_key", ondelete="CASCADE"),
        primary_key=True,
        nullable=False,
    )

    def __init__(self, media_id: int, artist_key: str) -> None:
        kwargs: dict[str, int | str] = {}
        kwargs["media_id"] = media_id
        kwargs["artist_key"] = artist_key
        for k, v in kwargs.items():
            setattr(self, k, v)
