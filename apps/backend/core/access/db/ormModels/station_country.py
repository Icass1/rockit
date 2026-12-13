from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase


class CoreStationCountryRow(CoreBase):
    __tablename__ = "station_country"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    source_key: Mapped[str] = mapped_column(String, primary_key=True, nullable=False)
    name: Mapped[str | None] = mapped_column(String, nullable=True)
    country_code: Mapped[str | None] = mapped_column(String, nullable=True)

    def __init__(
        self, source_key: str, name: str | None = None, country_code: str | None = None
    ) -> None:
        kwargs: dict[str, None | str] = {}
        kwargs["source_key"] = source_key
        kwargs["name"] = name
        kwargs["country_code"] = country_code
        for k, v in kwargs.items():
            setattr(self, k, v)
