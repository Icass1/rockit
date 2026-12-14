"""EBU R128 loudness measurement of stored songs, for playback normalization.

The scanner measures one file at a time in the background: newly downloaded songs
first, then the rest of the library. It never changes the stored files, and
playback never waits for it; clients play a song unnormalized until it is measured.
"""

import asyncio
import math
import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

from config import settings
from core.access.audioLoudnessAccess import (
    STATUS_FAILED,
    STATUS_READY,
    STATUS_UNAVAILABLE,
    AudioLoudnessAccess,
    LoudnessClaim,
)
from core.access.db import db_context
from core.access.db.ormModels.audioLoudness import AudioLoudnessRow
from core.responses.mediaLoudnessInfo import MediaLoudnessInfo
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)

# A two-hour concert decodes in a few minutes even on a slow host.
MEASURE_TIMEOUT_SECONDS = 30 * 60
MAX_STDERR_BYTES = 1024 * 1024
MAX_ATTEMPTS = 3
RETRY_DELAYS = (timedelta(minutes=10), timedelta(hours=2), timedelta(hours=24))
LEASE = timedelta(seconds=MEASURE_TIMEOUT_SECONDS + 5 * 60)
IDLE_SECONDS = 60.0
ERROR_SECONDS = 30.0
# ebur128 reports gated silence as -70 LUFS and digital silence as a -inf peak.
SILENCE_LUFS = -70.0
# FFmpeg's error when the file has no audio stream to map, as in a silent video.
NO_AUDIO_STREAM = "matches no streams"

_SUMMARY = re.compile(
    r"Summary:.*?I:\s+(?P<lufs>-?[\d.]+|-?inf)\s+LUFS.*?Peak:\s+(?P<peak>-?[\d.]+|-?inf)\s+dBFS",
    re.DOTALL,
)


@dataclass
class LoudnessMeasurement:
    integrated_lufs: float
    true_peak_dbtp: float

    @property
    def measurable(self) -> bool:
        """Silent or near-silent audio has no loudness to normalize."""
        return (
            math.isfinite(self.integrated_lufs)
            and math.isfinite(self.true_peak_dbtp)
            and self.integrated_lufs > SILENCE_LUFS
        )


def parse_summary(output: str) -> LoudnessMeasurement | None:
    """Read the integrated loudness and true peak from FFmpeg's ebur128 summary."""
    match = None
    for match in _SUMMARY.finditer(output):
        pass
    if match is None:
        return None
    return LoudnessMeasurement(
        integrated_lufs=float(match.group("lufs")), true_peak_dbtp=float(match.group("peak"))
    )


async def measure_async(path: Path) -> Result[LoudnessMeasurement]:
    """Decode the whole first audio stream and measure it, with bounded time and output."""
    process = await asyncio.create_subprocess_exec(
        "nice",
        "-n",
        "10",
        "ffmpeg",
        "-nostdin",
        "-hide_banner",
        "-nostats",
        "-v",
        "info",
        "-threads",
        "1",
        "-filter_threads",
        "1",
        "-protocol_whitelist",
        "file",
        "-i",
        f"file:{path}",
        "-map",
        "0:a:0",
        "-vn",
        "-sn",
        "-dn",
        "-af",
        "ebur128=peak=true:framelog=quiet",
        "-f",
        "null",
        "-",
        stdout=asyncio.subprocess.DEVNULL,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        assert process.stderr is not None
        output = bytearray()
        async with asyncio.timeout(MEASURE_TIMEOUT_SECONDS):
            while chunk := await process.stderr.read(65536):
                # Keep the tail: the summary is printed last.
                output.extend(chunk)
                if len(output) > MAX_STDERR_BYTES:
                    del output[: len(output) - MAX_STDERR_BYTES]
            return_code = await process.wait()
    except TimeoutError:
        logger.warning(f"Loudness measurement timed out after {MEASURE_TIMEOUT_SECONDS}s")
        return Result(code=ResultCode.SERVICE_UNAVAILABLE, message="Loudness measurement timed out")
    finally:
        if process.returncode is None:
            process.kill()
            await process.wait()

    if return_code != 0 and NO_AUDIO_STREAM in output.decode(errors="replace"):
        # Nothing to normalize; recorded like silence instead of retried.
        return Result(
            code=ResultCode.OK,
            message="No audio stream",
            result=LoudnessMeasurement(integrated_lufs=-math.inf, true_peak_dbtp=-math.inf),
        )
    if return_code != 0:
        logger.warning(f"FFmpeg could not decode the audio (exit code {return_code})")
        return Result(code=ResultCode.VALIDATION_ERROR, message="Audio could not be decoded")
    measurement = parse_summary(output.decode(errors="replace"))
    if measurement is None:
        logger.warning("FFmpeg printed no loudness summary")
        return Result(code=ResultCode.VALIDATION_ERROR, message="No loudness summary")
    return Result(code=ResultCode.OK, message="OK", result=measurement)


def describe_measurement(measurement: AudioLoudnessRow | None) -> MediaLoudnessInfo:
    """How a song's or video's measurement reads in the media information dialog."""
    if (
        measurement is not None
        and measurement.status == STATUS_READY
        and measurement.integrated_lufs is not None
        and measurement.true_peak_dbtp is not None
    ):
        return MediaLoudnessInfo(
            status="ready",
            integratedLufs=measurement.integrated_lufs,
            truePeakDbtp=measurement.true_peak_dbtp,
        )
    if measurement is not None and measurement.status == STATUS_UNAVAILABLE:
        return MediaLoudnessInfo(status="silent")
    if not settings.LOUDNESS_ANALYSIS_ENABLED:
        return MediaLoudnessInfo(status="disabled")
    if (
        measurement is not None
        and measurement.status == STATUS_FAILED
        and measurement.attempts >= MAX_ATTEMPTS
    ):
        return MediaLoudnessInfo(status="failed")
    return MediaLoudnessInfo(status="pending")


class LoudnessScanner:
    """Background worker that keeps every stored song's measurement current."""

    def __init__(self) -> None:
        self._wake = asyncio.Event()

    async def wake_async(self) -> None:
        """Look for new work now instead of at the next idle check."""
        self._wake.set()

    async def run_async(self) -> None:
        """Measure files until cancelled; errors pause the loop instead of ending it."""
        logger.info("Loudness scanner started.")
        while True:
            # Cleared before the pass, so a wake during a measurement is not lost.
            self._wake.clear()
            try:
                scanned = await self.scan_once_async()
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Loudness scanner iteration failed")
                await asyncio.sleep(ERROR_SECONDS)
                continue
            if scanned.is_not_ok():
                await asyncio.sleep(ERROR_SECONDS)
            elif not scanned.result():
                try:
                    await asyncio.wait_for(self._wake.wait(), timeout=IDLE_SECONDS)
                except TimeoutError:
                    pass

    async def scan_once_async(self) -> Result[bool]:
        """Measure at most one file. The result says whether there was a file to measure."""
        now = datetime.now(UTC)
        async with db_context.session_scope_async() as session:
            claimed = await AudioLoudnessAccess.claim_next_async(
                session=session, now=now, lease_until=now + LEASE, max_attempts=MAX_ATTEMPTS
            )
        if claimed.is_not_ok():
            logger.error(f"Could not claim a file for loudness analysis. {claimed.info()}")
            return Result(code=claimed.code(), message=claimed.message())
        claims = claimed.result()
        if not claims:
            return Result(code=ResultCode.OK, message="OK", result=False)
        claim = claims[0]

        measured = await self._measure_claim_async(claim=claim)
        await self._record_async(claim=claim, measured=measured)
        return Result(code=ResultCode.OK, message="OK", result=True)

    @staticmethod
    async def _measure_claim_async(claim: LoudnessClaim) -> Result[LoudnessMeasurement]:
        from core.framework.objectFiles import ObjectFiles

        try:
            async with ObjectFiles.local_copy_async(claim.key) as local_path:
                return await measure_async(path=Path(local_path))
        except Exception as e:
            logger.warning(f"Could not download stored audio for loudness analysis: {e}")
            return Result(code=ResultCode.SERVICE_UNAVAILABLE, message="Stored audio unavailable")

    @staticmethod
    async def _record_async(claim: LoudnessClaim, measured: Result[LoudnessMeasurement]) -> None:
        now = datetime.now(UTC)
        if measured.is_ok():
            measurement = measured.result()
            if measurement.measurable:
                status = STATUS_READY
                lufs: float | None = measurement.integrated_lufs
                peak: float | None = measurement.true_peak_dbtp
            else:
                status, lufs, peak = STATUS_UNAVAILABLE, None, None
            next_attempt_at = now
        else:
            logger.warning(
                f"Loudness analysis attempt {claim.attempts} of storage object "
                f"{claim.storage_object_id} failed. {measured.info()}"
            )
            status, lufs, peak = STATUS_FAILED, None, None
            delay = RETRY_DELAYS[min(claim.attempts, len(RETRY_DELAYS)) - 1]
            next_attempt_at = now + delay

        async with db_context.session_scope_async() as session:
            recorded = await AudioLoudnessAccess.record_async(
                session=session,
                claim=claim,
                status=status,
                next_attempt_at=next_attempt_at,
                integrated_lufs=lufs,
                true_peak_dbtp=peak,
            )
            if recorded.is_not_ok():
                logger.error(f"Could not record loudness analysis. {recorded.info()}")


loudness_scanner = LoudnessScanner()
