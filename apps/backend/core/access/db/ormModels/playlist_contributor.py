from sqlalchemy import ForeignKey, Integer
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CorePlaylistContributorRow(CoreBase):
    __tablename__ = "playlist_contributor"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    playlist_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.media.id", ondelete="CASCADE"), primary_key=True, nullable=False
    )
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.user.id", ondelete="CASCADE"), primary_key=True, nullable=False
    )
    role_key: Mapped[int] = mapped_column(Integer, nullable=False)

    def __init__(self, playlist_id: int, user_id: int, role_key: int) -> None:
        kwargs: dict[str, int] = {}
        kwargs["playlist_id"] = playlist_id
        kwargs["user_id"] = user_id
        kwargs["role_key"] = role_key
        for k, v in kwargs.items():
            setattr(self, k, v)
