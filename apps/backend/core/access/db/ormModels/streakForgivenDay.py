from datetime import date

from sqlalchemy import Date, Integer
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase
from core.access.db.ormModels.declarativeMixin import (
    TableAutoincrementId,
    TableDateAdded,
)


class StreakForgivenDayRow(CoreBase, TableAutoincrementId, TableDateAdded):
    """A UTC day the backend was down long enough that no listening streak breaks on it."""

    __tablename__ = "streak_forgiven_day"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    day: Mapped[date] = mapped_column(Date, nullable=False, unique=True)
    downtime_seconds: Mapped[int] = mapped_column(Integer, nullable=False)

    def __init__(self, day: date, downtime_seconds: int, id: int | None = None) -> None:
        kwargs: dict[str, None | date | int] = {}
        kwargs["day"] = day
        kwargs["downtime_seconds"] = downtime_seconds
        if id is not None:
            kwargs["id"] = id
        for k, v in kwargs.items():
            setattr(self, k, v)
