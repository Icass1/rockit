"""Loudness measurements of stored song files and the queue of files still to measure.

A measurement belongs to one storage-object revision (etag and size) and one
analysis version. Anything else is stale: responses ignore it and the scanner
measures the file again.
"""

from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.elements import ColumnElement

from core.access.db.ormModels.audioLoudness import AudioLoudnessRow
from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.song import CoreSongRow
from core.access.db.ormModels.storageObject import StorageObjectRow
from core.access.db.ormModels.video import CoreVideoRow
from core.utils.safeAsyncCall import safe_async
from result import Result, ResultCode

# Bump to measure every file again, for example after changing the FFmpeg filter.
LOUDNESS_ANALYSIS_VERSION = "ebur128-v1"

STATUS_RUNNING = "running"
STATUS_READY = "ready"
STATUS_UNAVAILABLE = "unavailable"
STATUS_FAILED = "failed"


@dataclass
class LoudnessClaim:
    storage_object_id: int
    key: str
    etag: str | None
    size_bytes: int
    attempts: int


def is_current() -> ColumnElement[bool]:
    """The measurement matches the stored file revision and the analysis version."""
    return and_(
        AudioLoudnessRow.etag.is_not_distinct_from(StorageObjectRow.etag),
        AudioLoudnessRow.size_bytes == StorageObjectRow.size_bytes,
        AudioLoudnessRow.analysis_version == LOUDNESS_ANALYSIS_VERSION,
    )


@dataclass
class MediaLoudness:
    """The measurement of a song's or video's current file; None while it has none."""

    measurement: AudioLoudnessRow | None


class AudioLoudnessAccess:
    @staticmethod
    @safe_async
    async def get_media_loudness_async(
        session: AsyncSession, public_id: str
    ) -> Result[list[MediaLoudness]]:
        """The measurement, if current; empty unless this is a stored song or video."""
        row = (
            await session.execute(
                # The file's id keeps the row when no measurement joins: a lone
                # outer-joined entity yields no row at all.
                select(StorageObjectRow.id, AudioLoudnessRow)
                .select_from(CoreMediaRow)
                .outerjoin(CoreSongRow, CoreSongRow.id == CoreMediaRow.id)
                .outerjoin(CoreVideoRow, CoreVideoRow.id == CoreMediaRow.id)
                .join(
                    StorageObjectRow,
                    StorageObjectRow.id
                    == func.coalesce(CoreSongRow.storage_object_id, CoreVideoRow.storage_object_id),
                )
                .outerjoin(
                    AudioLoudnessRow,
                    (AudioLoudnessRow.storage_object_id == StorageObjectRow.id) & is_current(),
                )
                .where(CoreMediaRow.public_id == public_id)
            )
        ).one_or_none()
        if row is None:
            return Result(code=ResultCode.OK, message="OK", result=[])
        return Result(code=ResultCode.OK, message="OK", result=[MediaLoudness(measurement=row[1])])

    @staticmethod
    @safe_async
    async def claim_next_async(
        session: AsyncSession, now: datetime, lease_until: datetime, max_attempts: int
    ) -> Result[list[LoudnessClaim]]:
        """Claim one file to measure: videos first, then songs, newest first within each.

        Empty when all are done.

        A file qualifies when it has no current measurement, or its last attempt failed
        or was abandoned and its retry time has come. The storage-object row lock and
        the running lease keep other API workers from claiming the same file.
        """
        current = is_current()
        retryable = and_(
            AudioLoudnessRow.status.in_([STATUS_FAILED, STATUS_RUNNING]),
            AudioLoudnessRow.next_attempt_at <= now,
            AudioLoudnessRow.attempts < max_attempts,
        )
        row = (
            await session.execute(
                select(
                    StorageObjectRow.id,
                    StorageObjectRow.key,
                    StorageObjectRow.etag,
                    StorageObjectRow.size_bytes,
                    current.label("current"),
                    AudioLoudnessRow.attempts,
                )
                .outerjoin(CoreSongRow, CoreSongRow.storage_object_id == StorageObjectRow.id)
                .outerjoin(CoreVideoRow, CoreVideoRow.storage_object_id == StorageObjectRow.id)
                .outerjoin(
                    AudioLoudnessRow,
                    AudioLoudnessRow.storage_object_id == StorageObjectRow.id,
                )
                .where(
                    or_(CoreSongRow.id.is_not(None), CoreVideoRow.id.is_not(None)),
                    or_(
                        AudioLoudnessRow.storage_object_id.is_(None),
                        ~current,
                        retryable,
                    ),
                )
                .order_by(
                    CoreVideoRow.id.is_(None),
                    func.coalesce(CoreVideoRow.id, CoreSongRow.id).desc(),
                )
                .limit(1)
                .with_for_update(of=StorageObjectRow, skip_locked=True)
            )
        ).one_or_none()
        if row is None:
            return Result(code=ResultCode.OK, message="OK", result=[])

        storage_object_id, key, etag, size_bytes, is_current_row, previous_attempts = row
        # A new file revision starts its retry budget again.
        attempts = (previous_attempts if is_current_row else 0) + 1
        values = {
            "etag": etag,
            "size_bytes": size_bytes,
            "analysis_version": LOUDNESS_ANALYSIS_VERSION,
            "status": STATUS_RUNNING,
            "integrated_lufs": None,
            "true_peak_dbtp": None,
            "attempts": attempts,
            "next_attempt_at": lease_until,
        }
        await session.execute(
            insert(AudioLoudnessRow)
            .values(storage_object_id=storage_object_id, **values)
            .on_conflict_do_update(index_elements=[AudioLoudnessRow.storage_object_id], set_=values)
        )
        return Result(
            code=ResultCode.OK,
            message="OK",
            result=[
                LoudnessClaim(
                    storage_object_id=storage_object_id,
                    key=key,
                    etag=etag,
                    size_bytes=size_bytes,
                    attempts=attempts,
                )
            ],
        )

    @staticmethod
    @safe_async
    async def record_async(
        session: AsyncSession,
        claim: LoudnessClaim,
        status: str,
        next_attempt_at: datetime,
        integrated_lufs: float | None = None,
        true_peak_dbtp: float | None = None,
    ) -> ResultCode:
        """Store the outcome of a claim, unless the file changed or was claimed again."""
        await session.execute(
            update(AudioLoudnessRow)
            .where(
                AudioLoudnessRow.storage_object_id == claim.storage_object_id,
                AudioLoudnessRow.etag.is_not_distinct_from(claim.etag),
                AudioLoudnessRow.size_bytes == claim.size_bytes,
                AudioLoudnessRow.analysis_version == LOUDNESS_ANALYSIS_VERSION,
                AudioLoudnessRow.attempts == claim.attempts,
                AudioLoudnessRow.status == STATUS_RUNNING,
            )
            .values(
                status=status,
                integrated_lufs=integrated_lufs,
                true_peak_dbtp=true_peak_dbtp,
                next_attempt_at=next_attempt_at,
            )
        )
        return ResultCode(code=ResultCode.OK, message="OK")
