from sqlalchemy import ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreSongRow(CoreBase):
    """Core's editable song record. The provider keeps the original source data."""

    __tablename__ = "song"
    __table_args__ = (
        Index("ix_core_song_album", "album_id", "disc_number", "track_number"),
        Index(
            "ix_core_song_name_trgm",
            "name",
            postgresql_using="gin",
            postgresql_ops={"name": "gin_trgm_ops"},
        ),
        {"schema": "core", "extend_existing": True},
    )

    id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.media.id", ondelete="CASCADE"), primary_key=True
    )
    name: Mapped[str] = mapped_column(String, nullable=False)
    album_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("core.album.id", ondelete="SET NULL"), nullable=True
    )
    duration_ms: Mapped[int] = mapped_column(Integer, nullable=False)
    real_duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    disc_number: Mapped[int] = mapped_column(Integer, nullable=False)
    track_number: Mapped[int] = mapped_column(Integer, nullable=False)
    # A song without its own image shows its album's image.
    image_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("core.image.id"), nullable=True
    )
    storage_object_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("core.storage_object.id"), nullable=True
    )
    isrc: Mapped[str | None] = mapped_column(String, nullable=True)

    def __init__(
        self,
        id: int,
        name: str,
        duration_ms: int,
        disc_number: int,
        track_number: int,
        album_id: int | None = None,
        real_duration_ms: int | None = None,
        image_id: int | None = None,
        storage_object_id: int | None = None,
        isrc: str | None = None,
    ) -> None:
        kwargs: dict[str, None | int | str] = {}
        kwargs["id"] = id
        kwargs["name"] = name
        kwargs["duration_ms"] = duration_ms
        kwargs["disc_number"] = disc_number
        kwargs["track_number"] = track_number
        kwargs["album_id"] = album_id
        kwargs["real_duration_ms"] = real_duration_ms
        kwargs["image_id"] = image_id
        kwargs["storage_object_id"] = storage_object_id
        kwargs["isrc"] = isrc
        for k, v in kwargs.items():
            setattr(self, k, v)
