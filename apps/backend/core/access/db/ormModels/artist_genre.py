from sqlalchemy import ForeignKey, Integer
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreArtistGenreRow(CoreBase):
    __tablename__ = "artist_genre"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    artist_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.artist.id", ondelete="CASCADE"), primary_key=True
    )
    genre_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.genre.id", ondelete="CASCADE"), primary_key=True
    )

    def __init__(self, artist_id: int, genre_id: int) -> None:
        kwargs: dict[str, int] = {}
        kwargs["artist_id"] = artist_id
        kwargs["genre_id"] = genre_id
        for k, v in kwargs.items():
            setattr(self, k, v)
