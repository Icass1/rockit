from sqlalchemy import ForeignKey, Integer
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CorePlaylistMediaDisabledRow(CoreBase):
    """Per-user disabled state of one playlist entry."""

    __tablename__ = "playlist_media_disabled"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    playlist_media_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.playlist_media.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.user.id", ondelete="CASCADE"), primary_key=True
    )

    def __init__(self, playlist_media_id: int, user_id: int) -> None:
        kwargs: dict[str, int] = {}
        kwargs["playlist_media_id"] = playlist_media_id
        kwargs["user_id"] = user_id
        for k, v in kwargs.items():
            setattr(self, k, v)
