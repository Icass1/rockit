from datetime import datetime

from sqlalchemy import Boolean, ForeignKey, Index, Integer
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase
from core.access.db.ormModels.declarativeMixin import TableAutoincrementId, TZAwareTimestamp


class CorePlaylistMediaRow(CoreBase, TableAutoincrementId):
    """One entry of a playlist. The same media may appear more than once."""

    __tablename__ = "playlist_media"
    __table_args__ = (
        Index("ix_core_playlist_media_order", "playlist_id", "position"),
        # Recommendation co-occurrence reads membership from both directions.
        Index("ix_core_playlist_media_media", "media_id", "playlist_id"),
        Index("ix_core_playlist_media_members", "playlist_id", "media_id"),
        {"schema": "core", "extend_existing": True},
    )

    playlist_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.playlist.id", ondelete="CASCADE"), nullable=False
    )
    media_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.media.id", ondelete="CASCADE"), nullable=False
    )
    position: Mapped[int] = mapped_column(Integer, nullable=False)
    added_at: Mapped[datetime] = mapped_column(TZAwareTimestamp, nullable=False)
    # Hidden for everyone, for example a track the source no longer offers.
    disabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    def __init__(
        self,
        playlist_id: int,
        media_id: int,
        position: int,
        added_at: datetime,
        disabled: bool = False,
        id: int | None = None,
    ) -> None:
        kwargs: dict[str, None | bool | datetime | int] = {}
        kwargs["playlist_id"] = playlist_id
        kwargs["media_id"] = media_id
        kwargs["position"] = position
        kwargs["added_at"] = added_at
        kwargs["disabled"] = disabled
        if id is not None:
            kwargs["id"] = id
        for k, v in kwargs.items():
            setattr(self, k, v)
