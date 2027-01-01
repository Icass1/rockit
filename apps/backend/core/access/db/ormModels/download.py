from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import Boolean, ForeignKey, Index, Integer, String, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from core.access.db.base import CoreBase
from core.access.db.ormModels.declarativeMixin import (
    TableAutoincrementId,
    TableDateAdded,
    TableDateUpdated,
    TablePublicId,
    TZAwareTimestamp,
)

if TYPE_CHECKING:
    from core.access.db.ormModels.downloadGroup import DownloadGroupRow
    from core.access.db.ormModels.downloadStatus import DownloadStatusRow


# To get the completed percetage of this download, the latest downoad status with the same
# download id will be used. So the percentage is determined by the latest download status of
# this download.
class DownloadRow(CoreBase, TableAutoincrementId, TablePublicId, TableDateUpdated, TableDateAdded):
    __tablename__ = "download"
    __table_args__ = (
        Index("ix_download_browse", "download_group_id", "seen", "id"),
        # Unfinished rows are the downloader's work queue.
        Index(
            "ix_download_queue",
            text("play_requested DESC"),
            "id",
            postgresql_where=text("status_key NOT IN (3, 4, 8)"),
        ),
        {"schema": "core", "extend_existing": True},
    )

    download_group_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.download_group.id"), nullable=False
    )
    media_id: Mapped[int] = mapped_column(Integer, ForeignKey("core.media.id"), nullable=False)
    status_key: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.download_status_enum.key"), nullable=False, default=1
    )

    seen: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )

    retry_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)

    # Download again even when a stored file exists.
    replace_existing: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    # Someone is waiting to hear this: run it first and publish its audio while it downloads.
    play_requested: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )
    # A retry is not claimed before this time.
    available_at: Mapped[datetime | None] = mapped_column(TZAwareTimestamp, nullable=True)
    # The downloader process running this row. An expired lease makes it claimable again.
    worker_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    lease_expires_at: Mapped[datetime | None] = mapped_column(TZAwareTimestamp, nullable=True)

    date_started: Mapped[datetime] = mapped_column(TZAwareTimestamp, nullable=False)
    date_ended: Mapped[datetime | None] = mapped_column(TZAwareTimestamp, nullable=True)

    download_group: Mapped["DownloadGroupRow"] = relationship(
        "DownloadGroupRow", back_populates="downloads"
    )
    download_status_list: Mapped[list["DownloadStatusRow"]] = relationship(
        "DownloadStatusRow", back_populates="download", order_by="DownloadStatusRow.id"
    )

    def __init__(
        self,
        download_group_id: int,
        media_id: int,
        date_started: datetime,
        public_id: str | None = None,
        status_key: int = 1,
        seen: bool = False,
        retry_count: int = 0,
        replace_existing: bool = False,
        play_requested: bool = False,
        available_at: datetime | None = None,
        worker_id: str | None = None,
        lease_expires_at: datetime | None = None,
        date_ended: datetime | None = None,
        id: int | None = None,
    ) -> None:
        kwargs: dict[str, None | bool | datetime | int | str] = {}
        kwargs["download_group_id"] = download_group_id
        kwargs["media_id"] = media_id
        kwargs["date_started"] = date_started
        if public_id is not None:
            kwargs["public_id"] = public_id
        kwargs["status_key"] = status_key
        kwargs["seen"] = seen
        kwargs["retry_count"] = retry_count
        kwargs["replace_existing"] = replace_existing
        kwargs["play_requested"] = play_requested
        kwargs["available_at"] = available_at
        kwargs["worker_id"] = worker_id
        kwargs["lease_expires_at"] = lease_expires_at
        kwargs["date_ended"] = date_ended
        if id is not None:
            kwargs["id"] = id
        for k, v in kwargs.items():
            setattr(self, k, v)
