from sqlalchemy import ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreCollectionItemDisabledRow(CoreBase):
    __tablename__ = "collection_item_disabled"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    source_key: Mapped[str] = mapped_column(
        String,
        ForeignKey("core.collection_item.source_key", ondelete="CASCADE"),
        primary_key=True,
        nullable=False,
    )
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.user.id", ondelete="CASCADE"), primary_key=True, nullable=False
    )

    def __init__(self, source_key: str, user_id: int) -> None:
        kwargs: dict[str, int | str] = {}
        kwargs["source_key"] = source_key
        kwargs["user_id"] = user_id
        for k, v in kwargs.items():
            setattr(self, k, v)
