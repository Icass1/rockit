"""Loudness measurements follow the stored file revision, and failed files are retried."""

import math
import shutil
import wave
from array import array
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import insert, update
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.audioLoudnessAccess import (
    STATUS_FAILED,
    STATUS_READY,
    STATUS_UNAVAILABLE,
    AudioLoudnessAccess,
    LoudnessClaim,
)
from core.access.coreMediaReadAccess import CoreMediaReadAccess
from core.access.coreSongAccess import CoreSongAccess
from core.access.coreVideoAccess import CoreVideoAccess
from core.access.db.ormModels.audioLoudness import AudioLoudnessRow
from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.storageObject import StorageObjectRow
from core.access.db.shared_metadata import shared_metadata
from core.framework.audio import loudness

NOW = datetime(2026, 12, 14, 12, tzinfo=UTC)
LEASE = NOW + timedelta(minutes=35)


async def _song_with_file(session: AsyncSession, number: int) -> tuple[str, int]:
    storage_id = 100 + number
    await session.execute(
        insert(shared_metadata.tables["core.storage_object"]),
        dict(
            id=storage_id,
            public_id=f"audio-{number}",
            bucket="test",
            key=f"songs/{number}.mp3",
            size_bytes=1000 + number,
            etag=f"etag-{number}",
        ),
    )
    song = (
        await CoreSongAccess.create_song_async(
            session=session,
            provider_id=2,
            provider_url="",
            name=f"Song {number}",
            album_id=None,
            duration_ms=1000,
            disc_number=1,
            track_number=number,
            image_id=None,
            artist_ids=[],
            storage_object_id=storage_id,
        )
    ).result()
    media = await session.get(CoreMediaRow, song.id)
    assert media is not None
    return media.public_id, storage_id


async def _claim(session: AsyncSession, now: datetime = NOW) -> LoudnessClaim | None:
    result = await AudioLoudnessAccess.claim_next_async(
        session=session, now=now, lease_until=now + timedelta(minutes=35), max_attempts=3
    )
    assert result.is_ok(), result.info()
    claims = result.result()
    assert len(claims) <= 1
    return claims[0] if claims else None


async def _loudness(session: AsyncSession, public_id: str) -> tuple[float, float] | None:
    records = await CoreMediaReadAccess.get_songs_async(session=session, public_ids=[public_id])
    assert records.is_ok(), records.info()
    row = records.result()[0].loudness
    if row is None:
        return None
    assert row.integrated_lufs is not None and row.true_peak_dbtp is not None
    return row.integrated_lufs, row.true_peak_dbtp


async def test_measurements_follow_the_file_revision(database: AsyncSession) -> None:
    older, older_storage = await _song_with_file(database, 1)
    newer, newer_storage = await _song_with_file(database, 2)

    # Newest songs first, and a running claim is not handed out twice.
    first = await _claim(database)
    second = await _claim(database)
    assert first is not None and second is not None
    assert (first.storage_object_id, second.storage_object_id) == (newer_storage, older_storage)
    assert (first.key, first.etag, first.size_bytes, first.attempts) == (
        "songs/2.mp3",
        "etag-2",
        1002,
        1,
    )
    assert await _claim(database) is None
    assert await _loudness(database, newer) is None

    recorded = await AudioLoudnessAccess.record_async(
        session=database,
        claim=first,
        status=STATUS_READY,
        next_attempt_at=NOW,
        integrated_lufs=-9.5,
        true_peak_dbtp=0.8,
    )
    assert recorded.is_ok(), recorded.info()
    silent = await AudioLoudnessAccess.record_async(
        session=database, claim=second, status=STATUS_UNAVAILABLE, next_attempt_at=NOW
    )
    assert silent.is_ok(), silent.info()
    assert await _loudness(database, newer) == (-9.5, 0.8)
    assert await _loudness(database, older) is None
    # Measured files, silent ones included, are done, even long after their lease.
    assert await _claim(database, now=NOW + timedelta(days=30)) is None

    # Re-downloading replaces the object under the same key: the measurement is stale.
    await database.execute(
        update(StorageObjectRow)
        .where(StorageObjectRow.id == newer_storage)
        .values(etag="etag-2-redownloaded", size_bytes=2002)
    )
    assert await _loudness(database, newer) is None
    again = await _claim(database)
    assert again is not None
    assert (again.storage_object_id, again.etag, again.size_bytes, again.attempts) == (
        newer_storage,
        "etag-2-redownloaded",
        2002,
        1,
    )


async def test_outdated_claims_cannot_overwrite_newer_state(database: AsyncSession) -> None:
    public_id, storage_id = await _song_with_file(database, 1)
    claim = await _claim(database)
    assert claim is not None

    # The file changes while it is being measured and is claimed again.
    await database.execute(
        update(StorageObjectRow).where(StorageObjectRow.id == storage_id).values(etag="replaced")
    )
    newer = await _claim(database)
    assert newer is not None and newer.etag == "replaced"

    stale = await AudioLoudnessAccess.record_async(
        session=database,
        claim=claim,
        status=STATUS_READY,
        next_attempt_at=NOW,
        integrated_lufs=-30.0,
        true_peak_dbtp=-10.0,
    )
    assert stale.is_ok(), stale.info()
    assert await _loudness(database, public_id) is None

    current = await AudioLoudnessAccess.record_async(
        session=database,
        claim=newer,
        status=STATUS_READY,
        next_attempt_at=NOW,
        integrated_lufs=-12.0,
        true_peak_dbtp=-0.5,
    )
    assert current.is_ok(), current.info()
    assert await _loudness(database, public_id) == (-12.0, -0.5)


async def test_failures_retry_after_their_delay_up_to_the_limit(database: AsyncSession) -> None:
    _public_id, storage_id = await _song_with_file(database, 1)
    now = NOW
    for attempt in (1, 2, 3):
        claim = await _claim(database, now=now)
        assert claim is not None
        assert (claim.storage_object_id, claim.attempts) == (storage_id, attempt)
        retry_at = now + timedelta(hours=1)
        failed = await AudioLoudnessAccess.record_async(
            session=database, claim=claim, status=STATUS_FAILED, next_attempt_at=retry_at
        )
        assert failed.is_ok(), failed.info()
        assert await _claim(database, now=now) is None
        now = retry_at

    # The retry budget is spent; only a new file revision is measured again.
    assert await _claim(database, now=now + timedelta(days=30)) is None
    await database.execute(
        update(StorageObjectRow).where(StorageObjectRow.id == storage_id).values(etag="fixed")
    )
    fresh = await _claim(database, now=now)
    assert fresh is not None and fresh.attempts == 1


async def test_abandoned_claims_are_reclaimed_after_their_lease(database: AsyncSession) -> None:
    _public_id, storage_id = await _song_with_file(database, 1)
    abandoned = await _claim(database)
    assert abandoned is not None

    assert await _claim(database, now=LEASE - timedelta(seconds=1)) is None
    reclaimed = await _claim(database, now=LEASE)
    assert reclaimed is not None
    assert (reclaimed.storage_object_id, reclaimed.attempts) == (storage_id, 2)


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="FFmpeg unavailable")
async def test_scanner_measures_stored_files_and_schedules_retries(
    database: AsyncSession, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    """One scanner pass per file: real FFmpeg output lands on the song response."""
    tone = tmp_path / "tone.wav"
    samples = array("h")
    for i in range(3 * 48000):
        value = int(32767 * 0.5 * math.sin(2 * math.pi * 1000 * i / 48000))
        samples.extend((value, value))
    with wave.open(str(tone), "wb") as output:
        output.setnchannels(2)
        output.setsampwidth(2)
        output.setframerate(48000)
        output.writeframes(samples.tobytes())
    broken = tmp_path / "broken.mp3"
    broken.write_bytes(b"not audio" * 100)
    files = {"songs/1.mp3": tone, "songs/2.mp3": broken}

    @asynccontextmanager
    async def local_copy(key: str) -> AsyncGenerator[str]:
        yield str(files[key])

    @asynccontextmanager
    async def session_scope() -> AsyncGenerator[AsyncSession]:
        yield database

    from core.access.db import db_context
    from core.framework.objectFiles import ObjectFiles

    monkeypatch.setattr(ObjectFiles, "local_copy_async", local_copy)
    monkeypatch.setattr(db_context, "session_scope_async", session_scope)
    measured, _ = await _song_with_file(database, 1)
    broken_id, broken_storage = await _song_with_file(database, 2)
    scanner = loudness.LoudnessScanner()

    started = datetime.now(UTC)
    for expected in (True, True, False):
        scanned = await scanner.scan_once_async()
        assert scanned.is_ok(), scanned.info()
        assert scanned.result() is expected

    value = await _loudness(database, measured)
    assert value is not None
    assert -8 < value[0] < -4 and value[1] == pytest.approx(-6.0, abs=0.5)
    assert await _loudness(database, broken_id) is None
    row = await database.get(AudioLoudnessRow, broken_storage)
    assert row is not None
    assert (row.status, row.attempts) == (STATUS_FAILED, 1)
    assert row.next_attempt_at >= started + loudness.RETRY_DELAYS[0]


async def _dialog_status(session: AsyncSession, public_id: str) -> str | None:
    result = await AudioLoudnessAccess.get_media_loudness_async(
        session=session, public_id=public_id
    )
    assert result.is_ok(), result.info()
    if not result.result():
        return None
    described = loudness.describe_measurement(result.result()[0].measurement)
    return f"{described.status} {described.integratedLufs} {described.truePeakDbtp}"


async def test_media_information_reads_the_current_measurement(database: AsyncSession) -> None:
    measured, measured_storage = await _song_with_file(database, 1)
    silent, _ = await _song_with_file(database, 2)
    assert await _dialog_status(database, measured) == "pending None None"
    assert await _dialog_status(database, "not-a-song") is None

    claims = [await _claim(database), await _claim(database)]
    assert all(claim is not None for claim in claims)
    by_storage = {claim.storage_object_id: claim for claim in claims if claim is not None}
    # Running measurements read as pending, not as values.
    assert await _dialog_status(database, measured) == "pending None None"
    for storage_id, claim in by_storage.items():
        recorded = await AudioLoudnessAccess.record_async(
            session=database,
            claim=claim,
            status=STATUS_READY if storage_id == measured_storage else STATUS_UNAVAILABLE,
            next_attempt_at=NOW,
            integrated_lufs=-9.5 if storage_id == measured_storage else None,
            true_peak_dbtp=0.8 if storage_id == measured_storage else None,
        )
        assert recorded.is_ok(), recorded.info()
    assert await _dialog_status(database, measured) == "ready -9.5 0.8"
    assert await _dialog_status(database, silent) == "silent None None"

    await database.execute(
        update(StorageObjectRow)
        .where(StorageObjectRow.id == measured_storage)
        .values(etag="etag-1-redownloaded")
    )
    assert await _dialog_status(database, measured) == "pending None None"


async def _video_with_file(session: AsyncSession, number: int) -> tuple[str, int]:
    storage_id = 100 + number
    await session.execute(
        insert(shared_metadata.tables["core.storage_object"]),
        dict(
            id=storage_id,
            public_id=f"video-{number}",
            bucket="test",
            key=f"videos/{number}.mp4",
            size_bytes=5000 + number,
            etag=f"video-etag-{number}",
        ),
    )
    video = (
        await CoreVideoAccess.create_video_async(
            session=session,
            provider_id=2,
            provider_url="",
            name=f"Video {number}",
            duration_ms=1000,
            aspect_ratio=16 / 9,
            image_id=None,
            artist_ids=[],
            storage_object_id=storage_id,
        )
    ).result()
    media = await session.get(CoreMediaRow, video.id)
    assert media is not None
    return media.public_id, storage_id


async def test_videos_are_measured_first_and_carry_their_loudness(
    database: AsyncSession,
) -> None:
    _, older_song = await _song_with_file(database, 1)
    older_video_id, older_video = await _video_with_file(database, 2)
    _, newer_song = await _song_with_file(database, 3)
    newer_video_id, newer_video = await _video_with_file(database, 4)
    # A video without a stored file has nothing to measure.
    await CoreVideoAccess.create_video_async(
        session=database,
        provider_id=2,
        provider_url="",
        name="Not downloaded",
        duration_ms=1000,
        aspect_ratio=16 / 9,
        image_id=None,
        artist_ids=[],
    )

    claims = [await _claim(database) for _ in range(5)]
    assert [claim.storage_object_id if claim else None for claim in claims] == [
        newer_video,
        older_video,
        newer_song,
        older_song,
        None,
    ]
    video_claim = claims[0]
    assert video_claim is not None and video_claim.key == "videos/4.mp4"
    assert await _dialog_status(database, newer_video_id) == "pending None None"

    recorded = await AudioLoudnessAccess.record_async(
        session=database,
        claim=video_claim,
        status=STATUS_READY,
        next_attempt_at=NOW,
        integrated_lufs=-17.5,
        true_peak_dbtp=-2.0,
    )
    assert recorded.is_ok(), recorded.info()
    videos = await CoreMediaReadAccess.get_videos_async(
        session=database, public_ids=[newer_video_id, older_video_id]
    )
    assert videos.is_ok(), videos.info()
    loudness = {
        record.media.public_id: (
            None
            if record.loudness is None
            else (record.loudness.integrated_lufs, record.loudness.true_peak_dbtp)
        )
        for record in videos.result()
    }
    assert loudness == {newer_video_id: (-17.5, -2.0), older_video_id: None}
    assert await _dialog_status(database, newer_video_id) == "ready -17.5 -2.0"
