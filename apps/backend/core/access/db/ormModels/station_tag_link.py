from sqlalchemy import ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreStationTagLinkRow(CoreBase):
    __tablename__ = "station_tag_link"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    station_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.media.id", ondelete="CASCADE"), primary_key=True, nullable=False
    )
    tag_key: Mapped[str] = mapped_column(
        String,
        ForeignKey("core.station_tag.source_key", ondelete="CASCADE"),
        primary_key=True,
        nullable=False,
    )

    def __init__(self, station_id: int, tag_key: str) -> None:
        kwargs: dict[str, int | str] = {}
        kwargs["station_id"] = station_id
        kwargs["tag_key"] = tag_key
        for k, v in kwargs.items():
            setattr(self, k, v)
