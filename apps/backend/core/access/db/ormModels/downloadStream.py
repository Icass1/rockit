from sqlalchemy import ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase
from core.access.db.ormModels.declarativeMixin import (
    TableAutoincrementId,
    TableDateAdded,
    TablePublicId,
)


class DownloadStreamRow(CoreBase, TableAutoincrementId, TablePublicId, TableDateAdded):
    """Audio published while its download is still running.

    The downloader appends numbered MP3 parts to object storage and raises part_count
    after each one. Every attempt gets its own row; the newest is the one to play.
    """

    __tablename__ = "download_stream"
    __table_args__ = (
        Index("ix_download_stream_download", "download_id", "id"),
        {"schema": "core", "extend_existing": True},
    )

    download_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.download.id", ondelete="CASCADE"), nullable=False
    )
    part_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="active")

    def __init__(
        self,
        download_id: int,
        public_id: str | None = None,
        part_count: int = 0,
        status: str = "active",
        id: int | None = None,
    ) -> None:
        kwargs: dict[str, None | int | str] = {}
        kwargs["download_id"] = download_id
        if public_id is not None:
            kwargs["public_id"] = public_id
        kwargs["part_count"] = part_count
        kwargs["status"] = status
        if id is not None:
            kwargs["id"] = id
        for k, v in kwargs.items():
            setattr(self, k, v)
