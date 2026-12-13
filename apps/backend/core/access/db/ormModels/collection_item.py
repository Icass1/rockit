from datetime import datetime

from sqlalchemy import BigInteger, Boolean, ForeignKey, Index, Integer, String, func
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase
from core.access.db.ormModels.declarativeMixin import TZAwareTimestamp


class CoreCollectionItemRow(CoreBase):
    __tablename__ = "collection_item"
    __table_args__ = (
        Index("ix_core_collection_parent_order", "parent_id", "position", "media_id"),
        Index("ix_core_collection_media_parent", "media_id", "parent_id"),
        {"schema": "core", "extend_existing": True},
    )

    source_key: Mapped[str] = mapped_column(String, primary_key=True, nullable=False)
    parent_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.media.id", ondelete="CASCADE"), nullable=False
    )
    media_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.media.id", ondelete="CASCADE"), nullable=False
    )
    position: Mapped[int] = mapped_column(BigInteger, nullable=False)
    added_at: Mapped[datetime] = mapped_column(
        TZAwareTimestamp, nullable=False, server_default=func.now()
    )
    disabled: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )

    def __init__(
        self,
        source_key: str,
        parent_id: int,
        media_id: int,
        position: int,
        added_at: datetime,
        disabled: bool = False,
    ) -> None:
        kwargs: dict[str, bool | datetime | int | str] = {}
        kwargs["source_key"] = source_key
        kwargs["parent_id"] = parent_id
        kwargs["media_id"] = media_id
        kwargs["position"] = position
        kwargs["added_at"] = added_at
        kwargs["disabled"] = disabled
        for k, v in kwargs.items():
            setattr(self, k, v)
