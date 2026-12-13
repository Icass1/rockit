from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreStationTagRow(CoreBase):
    __tablename__ = "station_tag"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    source_key: Mapped[str] = mapped_column(String, primary_key=True, nullable=False)
    name: Mapped[str] = mapped_column(String, nullable=False)

    def __init__(self, source_key: str, name: str) -> None:
        kwargs: dict[str, str] = {}
        kwargs["source_key"] = source_key
        kwargs["name"] = name
        for k, v in kwargs.items():
            setattr(self, k, v)
