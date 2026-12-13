from sqlalchemy import Float, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreStationRow(CoreBase):
    __tablename__ = "station"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.media.id", ondelete="CASCADE"), primary_key=True, nullable=False
    )
    stream_url: Mapped[str] = mapped_column(String, nullable=False)
    image_url: Mapped[str | None] = mapped_column(String, nullable=True)
    homepage: Mapped[str | None] = mapped_column(String, nullable=True)
    bitrate: Mapped[int | None] = mapped_column(Integer, nullable=True)
    geo_lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    geo_long: Mapped[float | None] = mapped_column(Float, nullable=True)
    country_key: Mapped[str | None] = mapped_column(String, nullable=True)
    codec_key: Mapped[str | None] = mapped_column(String, nullable=True)

    def __init__(
        self,
        id: int,
        stream_url: str,
        image_url: str | None = None,
        homepage: str | None = None,
        bitrate: int | None = None,
        geo_lat: float | None = None,
        geo_long: float | None = None,
        country_key: str | None = None,
        codec_key: str | None = None,
    ) -> None:
        kwargs: dict[str, None | float | int | str] = {}
        kwargs["id"] = id
        kwargs["stream_url"] = stream_url
        kwargs["image_url"] = image_url
        kwargs["homepage"] = homepage
        kwargs["bitrate"] = bitrate
        kwargs["geo_lat"] = geo_lat
        kwargs["geo_long"] = geo_long
        kwargs["country_key"] = country_key
        kwargs["codec_key"] = codec_key
        for k, v in kwargs.items():
            setattr(self, k, v)
