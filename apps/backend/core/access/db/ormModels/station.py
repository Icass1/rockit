from sqlalchemy import Float, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreStationRow(CoreBase):
    """Core's editable radio station record. The provider keeps the original source data."""

    __tablename__ = "station"
    __table_args__ = (
        Index(
            "ix_core_station_name_trgm",
            "name",
            postgresql_using="gin",
            postgresql_ops={"name": "gin_trgm_ops"},
        ),
        {"schema": "core", "extend_existing": True},
    )

    id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.media.id", ondelete="CASCADE"), primary_key=True
    )
    name: Mapped[str] = mapped_column(String, nullable=False)
    stream_url: Mapped[str] = mapped_column(String, nullable=False)
    image_url: Mapped[str | None] = mapped_column(String, nullable=True)
    homepage: Mapped[str | None] = mapped_column(String, nullable=True)
    bitrate: Mapped[int | None] = mapped_column(Integer, nullable=True)
    country: Mapped[str | None] = mapped_column(String, nullable=True)
    country_code: Mapped[str | None] = mapped_column(String, nullable=True)
    codec: Mapped[str | None] = mapped_column(String, nullable=True)
    tags: Mapped[str | None] = mapped_column(String, nullable=True)
    geo_lat: Mapped[float | None] = mapped_column(Float, nullable=True)
    geo_long: Mapped[float | None] = mapped_column(Float, nullable=True)

    def __init__(
        self,
        id: int,
        name: str,
        stream_url: str,
        image_url: str | None = None,
        homepage: str | None = None,
        bitrate: int | None = None,
        country: str | None = None,
        country_code: str | None = None,
        codec: str | None = None,
        tags: str | None = None,
        geo_lat: float | None = None,
        geo_long: float | None = None,
    ) -> None:
        kwargs: dict[str, None | float | int | str] = {}
        kwargs["id"] = id
        kwargs["name"] = name
        kwargs["stream_url"] = stream_url
        kwargs["image_url"] = image_url
        kwargs["homepage"] = homepage
        kwargs["bitrate"] = bitrate
        kwargs["country"] = country
        kwargs["country_code"] = country_code
        kwargs["codec"] = codec
        kwargs["tags"] = tags
        kwargs["geo_lat"] = geo_lat
        kwargs["geo_long"] = geo_long
        for k, v in kwargs.items():
            setattr(self, k, v)
