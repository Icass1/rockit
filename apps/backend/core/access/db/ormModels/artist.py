from sqlalchemy import ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreArtistRow(CoreBase):
    __tablename__ = "artist"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    source_key: Mapped[str] = mapped_column(String, primary_key=True, nullable=False)
    media_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("core.media.id", ondelete="CASCADE"), unique=True, nullable=True
    )
    name: Mapped[str] = mapped_column(String, nullable=False)
    image_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("core.image.id"), nullable=True
    )
    provider_url: Mapped[str] = mapped_column(String, nullable=False, server_default="")

    def __init__(
        self,
        source_key: str,
        name: str,
        media_id: int | None = None,
        image_id: int | None = None,
        provider_url: str = "",
    ) -> None:
        self.source_key = source_key
        self.name = name
        self.media_id = media_id
        self.image_id = image_id
        self.provider_url = provider_url
