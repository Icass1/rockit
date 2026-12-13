from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreStationCodecRow(CoreBase):
    __tablename__ = "station_codec"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    source_key: Mapped[str] = mapped_column(String, primary_key=True, nullable=False)
    name: Mapped[str | None] = mapped_column(String, nullable=True)

    def __init__(self, source_key: str, name: str | None = None) -> None:
        kwargs: dict[str, None | str] = {}
        kwargs["source_key"] = source_key
        kwargs["name"] = name
        for k, v in kwargs.items():
            setattr(self, k, v)
