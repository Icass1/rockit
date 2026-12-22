from datetime import datetime

from sqlalchemy import Index
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase
from core.access.db.ormModels.declarativeMixin import (
    TableAutoincrementId,
    TableDateAdded,
    TZAwareTimestamp,
)


class ServerUptimeRow(CoreBase, TableAutoincrementId, TableDateAdded):
    """One continuous run of a backend process: from start to its last heartbeat."""

    __tablename__ = "server_uptime"
    __table_args__ = (
        Index("server_uptime_last_seen_at_idx", "last_seen_at"),
        {"schema": "core", "extend_existing": True},
    )

    started_at: Mapped[datetime] = mapped_column(TZAwareTimestamp, nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(TZAwareTimestamp, nullable=False)

    def __init__(self, started_at: datetime, last_seen_at: datetime, id: int | None = None) -> None:
        kwargs: dict[str, None | datetime | int] = {}
        kwargs["started_at"] = started_at
        kwargs["last_seen_at"] = last_seen_at
        if id is not None:
            kwargs["id"] = id
        for k, v in kwargs.items():
            setattr(self, k, v)
