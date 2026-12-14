from sqlalchemy import ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreArtistRow(CoreBase):
    """Core's editable artist record. The provider keeps the original source data."""

    __tablename__ = "artist"
    __table_args__ = (
        Index(
            "ix_core_artist_name_trgm",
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
    image_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("core.image.id"), nullable=True
    )

    def __init__(self, id: int, name: str, image_id: int | None = None) -> None:
        kwargs: dict[str, None | int | str] = {}
        kwargs["id"] = id
        kwargs["name"] = name
        kwargs["image_id"] = image_id
        for k, v in kwargs.items():
            setattr(self, k, v)
