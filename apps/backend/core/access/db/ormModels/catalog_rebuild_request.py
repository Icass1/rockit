from datetime import datetime

from sqlalchemy import String, func
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase
from core.access.db.ormModels.declarativeMixin import TZAwareTimestamp


class CoreCatalogRebuildRequestRow(CoreBase):
    """A pending core catalog rebuild; business '*' requests every provider business."""

    __tablename__ = "catalog_rebuild_request"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    business: Mapped[str] = mapped_column(String, primary_key=True, nullable=False)
    requested_at: Mapped[datetime] = mapped_column(
        TZAwareTimestamp, nullable=False, server_default=func.now()
    )

    def __init__(self, business: str, requested_at: datetime) -> None:
        kwargs: dict[str, datetime | str] = {}
        kwargs["business"] = business
        kwargs["requested_at"] = requested_at
        for k, v in kwargs.items():
            setattr(self, k, v)
