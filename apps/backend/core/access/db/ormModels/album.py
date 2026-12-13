from sqlalchemy import ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreAlbumRow(CoreBase):
    __tablename__ = "album"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.media.id", ondelete="CASCADE"), primary_key=True, nullable=False
    )
    release_date: Mapped[str | None] = mapped_column(String, nullable=True)

    def __init__(self, id: int, release_date: str | None = None) -> None:
        kwargs: dict[str, None | int | str] = {}
        kwargs["id"] = id
        kwargs["release_date"] = release_date
        for k, v in kwargs.items():
            setattr(self, k, v)
