from sqlalchemy import ForeignKey, Integer
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreVideoRow(CoreBase):
    __tablename__ = "video"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.media.id", ondelete="CASCADE"), primary_key=True, nullable=False
    )
    duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    real_duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    storage_object_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("core.storage_object.id"), nullable=True
    )

    def __init__(
        self,
        id: int,
        duration_ms: int | None = None,
        real_duration_ms: int | None = None,
        storage_object_id: int | None = None,
    ) -> None:
        kwargs: dict[str, None | int] = {}
        kwargs["id"] = id
        kwargs["duration_ms"] = duration_ms
        kwargs["real_duration_ms"] = real_duration_ms
        kwargs["storage_object_id"] = storage_object_id
        for k, v in kwargs.items():
            setattr(self, k, v)
