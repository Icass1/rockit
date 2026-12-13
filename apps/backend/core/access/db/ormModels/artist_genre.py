from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreArtistGenreRow(CoreBase):
    __tablename__ = "artist_genre"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    artist_key: Mapped[str] = mapped_column(
        String,
        ForeignKey("core.artist.source_key", ondelete="CASCADE"),
        primary_key=True,
        nullable=False,
    )
    genre_key: Mapped[str] = mapped_column(
        String,
        ForeignKey("core.genre.source_key", ondelete="CASCADE"),
        primary_key=True,
        nullable=False,
    )

    def __init__(self, artist_key: str, genre_key: str) -> None:
        kwargs: dict[str, str] = {}
        kwargs["artist_key"] = artist_key
        kwargs["genre_key"] = genre_key
        for k, v in kwargs.items():
            setattr(self, k, v)
