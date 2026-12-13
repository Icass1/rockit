from sqlalchemy import ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreMediaSummaryRow(CoreBase):
    __tablename__ = "media_summary"
    __table_args__ = (
        Index(
            "ix_media_summary_name",
            "name",
            postgresql_using="gin",
            postgresql_ops={"name": "gin_trgm_ops"},
        ),
        {"schema": "core", "extend_existing": True},
    )

    id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.media.id", ondelete="CASCADE"), primary_key=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String, nullable=False)
    image_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("core.image.id"), nullable=True
    )
    provider_url: Mapped[str] = mapped_column(String, nullable=False, default="", server_default="")

    def __init__(
        self, id: int, name: str, image_id: int | None = None, provider_url: str = ""
    ) -> None:
        kwargs: dict[str, None | int | str] = {}
        kwargs["id"] = id
        kwargs["name"] = name
        kwargs["image_id"] = image_id
        kwargs["provider_url"] = provider_url
        for k, v in kwargs.items():
            setattr(self, k, v)
