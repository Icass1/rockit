from sqlalchemy import DOUBLE_PRECISION, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreVideoRow(CoreBase):
    """Core's editable video record. The provider keeps the original source data."""

    __tablename__ = "video"
    __table_args__ = (
        Index(
            "ix_core_video_name_trgm",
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
    # Displayed width / height.
    aspect_ratio: Mapped[float] = mapped_column(DOUBLE_PRECISION, nullable=False)
    duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    real_duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    image_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("core.image.id"), nullable=True
    )
    storage_object_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("core.storage_object.id"), nullable=True
    )

    def __init__(
        self,
        id: int,
        name: str,
        aspect_ratio: float,
        duration_ms: int | None = None,
        real_duration_ms: int | None = None,
        image_id: int | None = None,
        storage_object_id: int | None = None,
    ) -> None:
        kwargs: dict[str, None | float | int | str] = {}
        kwargs["id"] = id
        kwargs["name"] = name
        kwargs["aspect_ratio"] = aspect_ratio
        kwargs["duration_ms"] = duration_ms
        kwargs["real_duration_ms"] = real_duration_ms
        kwargs["image_id"] = image_id
        kwargs["storage_object_id"] = storage_object_id
        for k, v in kwargs.items():
            setattr(self, k, v)
