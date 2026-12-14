from datetime import datetime

from sqlalchemy import DOUBLE_PRECISION, BigInteger, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase
from core.access.db.ormModels.declarativeMixin import (
    TableDateAdded,
    TableDateUpdated,
    TZAwareTimestamp,
)


class AudioLoudnessRow(CoreBase, TableDateAdded, TableDateUpdated):
    """EBU R128 measurement of one stored audio file.

    etag, size_bytes and analysis_version record the exact file revision and
    measurement method. A row whose values differ from the current storage object,
    or from the current analysis version, is stale and is measured again.
    """

    __tablename__ = "audio_loudness"
    __table_args__ = (
        Index("ix_audio_loudness_status_next_attempt", "status", "next_attempt_at"),
        {"schema": "core", "extend_existing": True},
    )

    storage_object_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.storage_object.id", ondelete="CASCADE"), primary_key=True
    )
    etag: Mapped[str | None] = mapped_column(String, nullable=True)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    analysis_version: Mapped[str] = mapped_column(String, nullable=False)
    # running, ready, unavailable (measured, nothing to normalize) or failed.
    status: Mapped[str] = mapped_column(String(16), nullable=False)
    integrated_lufs: Mapped[float | None] = mapped_column(DOUBLE_PRECISION, nullable=True)
    true_peak_dbtp: Mapped[float | None] = mapped_column(DOUBLE_PRECISION, nullable=True)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    # Lease expiry while running; earliest retry after a failure.
    next_attempt_at: Mapped[datetime] = mapped_column(TZAwareTimestamp, nullable=False)

    def __init__(
        self,
        storage_object_id: int,
        size_bytes: int,
        analysis_version: str,
        status: str,
        next_attempt_at: datetime,
        etag: str | None = None,
        integrated_lufs: float | None = None,
        true_peak_dbtp: float | None = None,
        attempts: int = 0,
    ) -> None:
        kwargs: dict[str, None | datetime | float | int | str] = {}
        kwargs["storage_object_id"] = storage_object_id
        kwargs["size_bytes"] = size_bytes
        kwargs["analysis_version"] = analysis_version
        kwargs["status"] = status
        kwargs["next_attempt_at"] = next_attempt_at
        kwargs["etag"] = etag
        kwargs["integrated_lufs"] = integrated_lufs
        kwargs["true_peak_dbtp"] = true_peak_dbtp
        kwargs["attempts"] = attempts
        for k, v in kwargs.items():
            setattr(self, k, v)
