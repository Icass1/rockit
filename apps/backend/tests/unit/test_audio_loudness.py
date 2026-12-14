"""Loudness measurement must report real EBU R128 values and reject unusable audio."""

import asyncio
import math
import shutil
import wave
from array import array
from datetime import UTC, datetime
from pathlib import Path

import pytest

from core.access.audioLoudnessAccess import (
    STATUS_FAILED,
    STATUS_READY,
    STATUS_RUNNING,
    STATUS_UNAVAILABLE,
)
from core.access.db.ormModels.audioLoudness import AudioLoudnessRow
from core.framework.audio import loudness

pytestmark = [
    pytest.mark.unit,
    pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="FFmpeg unavailable"),
]


def _write_tone(path: Path, amplitude: float, seconds: float = 4.0) -> None:
    """Stereo 1 kHz sine at 48 kHz."""
    samples = array("h")
    for i in range(int(seconds * 48000)):
        value = int(32767 * amplitude * math.sin(2 * math.pi * 1000 * i / 48000))
        samples.extend((value, value))
    with wave.open(str(path), "wb") as output:
        output.setnchannels(2)
        output.setsampwidth(2)
        output.setframerate(48000)
        output.writeframes(samples.tobytes())


async def test_measures_integrated_loudness_and_true_peak(tmp_path: Path) -> None:
    loud, quiet = tmp_path / "loud.wav", tmp_path / "quiet.wav"
    _write_tone(loud, amplitude=0.5)
    _write_tone(quiet, amplitude=0.05)

    loud_result = await loudness.measure_async(path=loud)
    quiet_result = await loudness.measure_async(path=quiet)

    assert loud_result.is_ok(), loud_result.info()
    assert quiet_result.is_ok(), quiet_result.info()
    loud_value, quiet_value = loud_result.result(), quiet_result.result()
    # A stereo 1 kHz sine at -6 dBFS peak measures about -6 LUFS (K-weighting ~ +0.7 dB,
    # stereo +3 dB, sine RMS -3 dB).
    assert -8 < loud_value.integrated_lufs < -4
    assert loud_value.true_peak_dbtp == pytest.approx(-6.0, abs=0.5)
    # Ten times smaller amplitude is 20 dB quieter in loudness and in peak.
    assert loud_value.integrated_lufs - quiet_value.integrated_lufs == pytest.approx(20, abs=0.5)
    assert loud_value.true_peak_dbtp - quiet_value.true_peak_dbtp == pytest.approx(20, abs=0.5)
    assert loud_value.measurable and quiet_value.measurable


async def test_silence_is_measured_but_not_normalizable(tmp_path: Path) -> None:
    silent = tmp_path / "silent.wav"
    _write_tone(silent, amplitude=0.0)

    result = await loudness.measure_async(path=silent)

    assert result.is_ok(), result.info()
    assert result.result().integrated_lufs <= loudness.SILENCE_LUFS
    assert not result.result().measurable


async def _ffmpeg(*args: str) -> None:
    process = await asyncio.create_subprocess_exec(
        "ffmpeg",
        "-nostdin",
        "-v",
        "error",
        "-y",
        *args,
        stdout=asyncio.subprocess.DEVNULL,
        stderr=asyncio.subprocess.DEVNULL,
    )
    assert await process.wait() == 0


async def test_videos_measure_their_audio_and_videos_without_audio_are_silent(
    tmp_path: Path,
) -> None:
    tone, with_audio, without_audio = (
        tmp_path / "tone.wav",
        tmp_path / "with-audio.mkv",
        tmp_path / "without-audio.mkv",
    )
    _write_tone(tone, amplitude=0.5)
    picture = ["-f", "lavfi", "-i", "testsrc=size=64x48:rate=10", "-t", "4", "-c:v", "mpeg4"]
    await _ffmpeg(*picture, "-i", str(tone), "-c:a", "pcm_s16le", "-shortest", str(with_audio))
    await _ffmpeg(*picture, str(without_audio))

    measured = await loudness.measure_async(path=with_audio)
    tone_only = await loudness.measure_async(path=tone)
    assert measured.is_ok() and tone_only.is_ok(), measured.info()
    assert measured.result().integrated_lufs == pytest.approx(
        tone_only.result().integrated_lufs, abs=0.2
    )

    silent = await loudness.measure_async(path=without_audio)
    # Recorded as having nothing to normalize, not as a failure to retry.
    assert silent.is_ok(), silent.info()
    assert not silent.result().measurable


async def test_malformed_audio_fails_without_raising(tmp_path: Path) -> None:
    broken = tmp_path / "broken.mp3"
    broken.write_bytes(b"not audio at all" * 100)

    result = await loudness.measure_async(path=broken)

    assert result.is_not_ok()


def test_summary_parser_uses_the_final_summary() -> None:
    output = (
        "[Parsed_ebur128_0 @ 0x1] Summary:\n\n  Integrated loudness:\n"
        "    I:         -70.0 LUFS\n    Threshold: -70.0 LUFS\n\n"
        "  True peak:\n    Peak:       -inf dBFS\n"
        "[Parsed_ebur128_0 @ 0x1] Summary:\n\n  Integrated loudness:\n"
        "    I:         -23.4 LUFS\n    Threshold: -33.5 LUFS\n\n"
        "  Loudness range:\n    LRA:         5.1 LU\n\n"
        "  True peak:\n    Peak:        0.4 dBFS\n"
    )

    measurement = loudness.parse_summary(output)

    assert measurement == loudness.LoudnessMeasurement(integrated_lufs=-23.4, true_peak_dbtp=0.4)
    assert loudness.parse_summary("no summary here") is None
    silent = loudness.parse_summary(output[: output.index("[Parsed", 1)])
    assert silent is not None
    assert silent.true_peak_dbtp == -math.inf
    assert not silent.measurable


def _row(status: str, attempts: int = 1, lufs: float | None = None) -> AudioLoudnessRow:
    return AudioLoudnessRow(
        storage_object_id=1,
        size_bytes=1000,
        analysis_version="ebur128-v1",
        next_attempt_at=datetime.now(tz=UTC),
        status=status,
        attempts=attempts,
        integrated_lufs=lufs,
        true_peak_dbtp=None if lufs is None else -0.4,
    )


@pytest.mark.parametrize(
    ("measurement", "enabled", "expected"),
    [
        (_row(STATUS_READY, lufs=-8.2), True, ("ready", -8.2, -0.4)),
        (_row(STATUS_READY, lufs=-8.2), False, ("ready", -8.2, -0.4)),
        (_row(STATUS_UNAVAILABLE), True, ("silent", None, None)),
        (None, True, ("pending", None, None)),
        (_row(STATUS_RUNNING), True, ("pending", None, None)),
        (_row(STATUS_FAILED, attempts=2), True, ("pending", None, None)),
        (_row(STATUS_FAILED, attempts=loudness.MAX_ATTEMPTS), True, ("failed", None, None)),
        (None, False, ("disabled", None, None)),
        (_row(STATUS_FAILED, attempts=1), False, ("disabled", None, None)),
    ],
)
def test_measurements_read_as_dialog_statuses(
    monkeypatch: pytest.MonkeyPatch,
    measurement: AudioLoudnessRow | None,
    enabled: bool,
    expected: tuple[str, float | None, float | None],
) -> None:
    monkeypatch.setattr(loudness.settings, "LOUDNESS_ANALYSIS_ENABLED", enabled)
    described = loudness.describe_measurement(measurement)
    assert (described.status, described.integratedLufs, described.truePeakDbtp) == expected
