from sqlalchemy import Boolean, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CorePlaylistRow(CoreBase):
    __tablename__ = "playlist"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.media.id", ondelete="CASCADE"), primary_key=True, nullable=False
    )
    description: Mapped[str | None] = mapped_column(String, nullable=True)
    owner_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("core.user.id"), nullable=True)
    owner_name: Mapped[str | None] = mapped_column(String, nullable=True)
    is_public: Mapped[bool] = mapped_column(Boolean, nullable=False, server_default="true")

    def __init__(
        self,
        id: int,
        description: str | None = None,
        owner_id: int | None = None,
        owner_name: str | None = None,
        is_public: bool = True,
    ) -> None:
        self.id = id
        self.description = description
        self.owner_id = owner_id
        self.owner_name = owner_name
        self.is_public = is_public
