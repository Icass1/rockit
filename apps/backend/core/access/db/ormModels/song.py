from sqlalchemy import ForeignKey, Index, Integer
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreSongRow(CoreBase):
    __tablename__ = "song"
    __table_args__ = (
        Index("ix_core_song_album_order", "album_id", "disc_number", "track_number", "id"),
        {"schema": "core", "extend_existing": True},
    )

    id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.media.id", ondelete="CASCADE"), primary_key=True, nullable=False
    )
    album_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("core.media.id"), nullable=True
    )
    duration_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    real_duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    disc_number: Mapped[int] = mapped_column(Integer, nullable=False)
    track_number: Mapped[int] = mapped_column(Integer, nullable=False)
    storage_object_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("core.storage_object.id"), nullable=True
    )

    def __init__(
        self,
        id: int,
        duration_ms: int,
        disc_number: int,
        track_number: int,
        album_id: int | None = None,
        real_duration_ms: int | None = None,
        storage_object_id: int | None = None,
    ) -> None:
        kwargs: dict[str, None | int] = {}
        kwargs["id"] = id
        kwargs["duration_ms"] = duration_ms
        kwargs["disc_number"] = disc_number
        kwargs["track_number"] = track_number
        kwargs["album_id"] = album_id
        kwargs["real_duration_ms"] = real_duration_ms
        kwargs["storage_object_id"] = storage_object_id
        for k, v in kwargs.items():
            setattr(self, k, v)
