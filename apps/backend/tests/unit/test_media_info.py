"""Specifications describe stored streams without inventing missing quality data."""

import importlib
import shutil
import subprocess
from datetime import UTC, datetime
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException, Response

from core.access.audioLoudnessAccess import AudioLoudnessAccess, MediaLoudness
from core.access.db.ormModels.audioLoudness import AudioLoudnessRow
from core.access.db.ormModels.storageObject import StorageObjectRow
from core.access.mediaAccess import MediaAccess
from core.framework.media import info
from core.framework.storage import Storage
from result import Result, ResultCode
from youtube.youtubeApiTypes.rawYoutubeApiVideo import RawYoutubeVideo

pytestmark = pytest.mark.unit


@pytest.fixture(autouse=True)
def _no_song_loudness(monkeypatch: pytest.MonkeyPatch) -> None:
    """Specification tests run without a database; loudness has its own tests."""
    monkeypatch.setattr(
        AudioLoudnessAccess,
        "get_media_loudness_async",
        AsyncMock(return_value=Result(code=ResultCode.OK, message="OK", result=[])),
    )


def test_audio_quality_and_cover_art() -> None:
    result = info.parse_probe(
        data={
            "format": {"format_name": "flac", "duration": "10.5", "bit_rate": "910000"},
            "streams": [
                {
                    "codec_type": "audio",
                    "codec_name": "flac",
                    "sample_rate": "96000",
                    "bits_per_raw_sample": "24",
                    "channels": 2,
                    "channel_layout": "stereo",
                },
                {"codec_type": "video", "codec_name": "mjpeg", "disposition": {"attached_pic": 1}},
            ],
        },
        size_bytes=12345,
    )
    assert result.durationMs == 10500
    assert result.sizeBytes == 12345
    assert result.bitrateBps == 910000
    assert not result.videoStreams
    audio = result.audioStreams[0]
    assert (audio.sampleRateHz, audio.bitDepth, audio.channels, audio.lossless) == (
        96000,
        24,
        2,
        True,
    )
    assert audio.bitrateBps is None  # The container bitrate is not an audio stream bitrate.


def test_video_and_multiple_audio_streams() -> None:
    result = info.parse_probe(
        data={
            "streams": [
                {
                    "codec_type": "video",
                    "codec_name": "h264",
                    "width": 1920,
                    "height": 1080,
                    "avg_frame_rate": "30000/1001",
                    "bit_rate": "5000000",
                    "pix_fmt": "yuv420p",
                    "color_space": "bt709",
                    "color_transfer": "bt709",
                },
                {
                    "codec_type": "audio",
                    "codec_name": "aac",
                    "sample_rate": "48000",
                    "bit_rate": "256000",
                    "bits_per_sample": 0,
                    "sample_fmt": "fltp",
                    "tags": {"language": "eng"},
                },
                {
                    "codec_type": "audio",
                    "codec_name": "opus",
                    "sample_rate": "48000",
                    "tags": {"language": "fra"},
                },
            ],
        },
        size_bytes=0,
    )
    assert result.videoStreams[0].frameRate == pytest.approx(29.97003)
    assert result.videoStreams[0].width == 1920
    assert result.videoStreams[0].bitrateBps == 5000000
    assert len(result.audioStreams) == 2
    assert result.audioStreams[0].bitDepth is None  # Floating decoder output is not source depth.
    assert result.audioStreams[0].lossless is False
    assert result.audioStreams[1].language == "fra"


@pytest.mark.parametrize("value", [None, "N/A", "0/0", "NaN", "inf", "-12", "0"])
def test_unknown_numbers_are_absent(value: str | None) -> None:
    result = info.parse_probe(
        data={
            "format": {"duration": value},
            "streams": [{"codec_type": "video", "avg_frame_rate": value, "bit_rate": value}],
        },
        size_bytes=0,
    )
    assert result.durationMs is None
    assert result.videoStreams[0].frameRate is None
    assert result.videoStreams[0].bitrateBps is None


def test_companded_pcm_is_not_assumed_lossless() -> None:
    result = info.parse_probe(
        data={"streams": [{"codec_type": "audio", "codec_name": "pcm_mulaw"}]}, size_bytes=0
    )
    assert result.audioStreams[0].lossless is None


async def test_missing_file_and_missing_media_do_not_probe(monkeypatch: pytest.MonkeyPatch) -> None:
    probe = AsyncMock()
    monkeypatch.setattr(info, "probe", probe)
    read = AsyncMock(return_value=Result(code=ResultCode.OK, message="OK", result=[]))
    monkeypatch.setattr(MediaAccess, "get_info_storage_async", read)
    result = await info.MediaInfo.get_async(session=AsyncMock(), public_id="song-uuid")
    assert result.is_ok() and result.result().status == "unavailable"
    read.return_value = Result(code=ResultCode.NOT_FOUND, message="Missing")
    result = await info.MediaInfo.get_async(session=AsyncMock(), public_id="missing")
    assert result.code() == ResultCode.NOT_FOUND
    probe.assert_not_awaited()


async def test_cache_uses_file_revision_and_failures_are_retryable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    file = StorageObjectRow(bucket="test", key="song.flac", public_id="object-uuid", etag="v1")
    file.date_updated = datetime.now(tz=UTC)
    monkeypatch.setattr(
        MediaAccess,
        "get_info_storage_async",
        AsyncMock(return_value=Result(code=ResultCode.OK, message="OK", result=[file])),
    )
    monkeypatch.setattr(
        Storage, "get_inspection_url_async", AsyncMock(return_value="https://storage/file")
    )
    probe = AsyncMock(return_value={"streams": [{"codec_type": "audio", "codec_name": "flac"}]})
    monkeypatch.setattr(info, "probe", probe)
    for _ in range(2):
        result = await info.MediaInfo.get_async(session=AsyncMock(), public_id="song-uuid")
        assert result.is_ok() and result.result().status == "ready"
    assert probe.await_count == 1
    file.etag = "v2"
    probe.side_effect = ValueError("corrupt file")
    result = await info.MediaInfo.get_async(session=AsyncMock(), public_id="song-uuid")
    assert result.is_ok() and result.result().status == "error"
    probe.side_effect = None
    result = await info.MediaInfo.get_async(session=AsyncMock(), public_id="song-uuid")
    assert result.is_ok() and result.result().status == "ready"
    assert probe.await_count == 3


async def test_probe_reaps_child_when_output_exceeds_limit(monkeypatch: pytest.MonkeyPatch) -> None:
    process = MagicMock(returncode=None)
    process.stdout.read = AsyncMock(return_value=b"x" * 65536)
    process.wait = AsyncMock(return_value=0)
    monkeypatch.setattr(info.asyncio, "create_subprocess_exec", AsyncMock(return_value=process))
    with pytest.raises(ValueError, match="exceeded limit"):
        await info.probe(url="https://storage/file")
    process.kill.assert_called_once()
    process.wait.assert_awaited_once()


async def test_controller_maps_missing_media(monkeypatch: pytest.MonkeyPatch) -> None:
    # Initialize the websocket package before controllers, as application startup does.
    importlib.import_module("core.framework.websocket")
    mediaController = importlib.import_module("core.controllers.mediaController")
    monkeypatch.setattr(
        mediaController.DBSessionMiddleware, "get_session", MagicMock(return_value=AsyncMock())
    )
    monkeypatch.setattr(
        info.MediaInfo,
        "get_async",
        AsyncMock(return_value=Result(code=ResultCode.NOT_FOUND, message="Missing")),
    )
    response = Response()
    with pytest.raises(HTTPException) as error:
        await mediaController.get_media_info(
            request=MagicMock(), response=response, public_id="missing"
        )
    assert error.value.status_code == 404
    assert response.headers["Cache-Control"] == "private, no-store"


async def test_access_scopes_public_id_and_media_types() -> None:
    session = AsyncMock()
    session.execute.return_value = MagicMock()
    session.execute.return_value.one_or_none.return_value = (7, None)
    result = await MediaAccess.get_info_storage_async(session=session, public_id="song-uuid")
    assert result.is_ok() and result.result() == []
    statement = session.execute.call_args.args[0]
    assert statement.compile().params["public_id_1"] == "song-uuid"
    assert "media_type_key" in str(statement)


@pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="FFmpeg unavailable")
async def test_real_stored_media_over_http(tmp_path: Path) -> None:
    """Exercise the actual inspector through the HTTP protocol used by S3."""
    file = tmp_path / "sample.mp4"
    subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=size=320x180:rate=30000/1001",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:sample_rate=48000",
            "-t",
            "1",
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "128k",
            "-movflags",
            "+faststart",
            str(file),
        ],
        check=True,
        timeout=15,
        capture_output=True,
    )
    server = ThreadingHTTPServer(
        ("127.0.0.1", 0), partial(SimpleHTTPRequestHandler, directory=str(tmp_path))
    )
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        data = await info.probe(url=f"http://127.0.0.1:{server.server_port}/sample.mp4")
        result = info.parse_probe(data=data, size_bytes=file.stat().st_size)
        assert result.status == "ready"
        assert result.audioStreams[0].sampleRateHz == 48000
        assert result.audioStreams[0].codec == "aac"
        assert result.audioStreams[0].bitrateBps is not None
        assert (result.videoStreams[0].width, result.videoStreams[0].height) == (320, 180)
        assert result.videoStreams[0].frameRate == pytest.approx(29.97003)
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)


async def test_song_loudness_is_added_without_changing_the_cache(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    file = StorageObjectRow(bucket="test", key="song.flac", public_id="object-uuid", etag="v1")
    file.date_updated = datetime.now(tz=UTC)
    monkeypatch.setattr(
        MediaAccess,
        "get_info_storage_async",
        AsyncMock(return_value=Result(code=ResultCode.OK, message="OK", result=[file])),
    )
    monkeypatch.setattr(
        Storage, "get_inspection_url_async", AsyncMock(return_value="https://storage/file")
    )
    probe = AsyncMock(return_value={"streams": [{"codec_type": "audio", "codec_name": "flac"}]})
    monkeypatch.setattr(info, "probe", probe)
    measured = AudioLoudnessRow(
        storage_object_id=1,
        size_bytes=1000,
        analysis_version="ebur128-v1",
        next_attempt_at=datetime.now(tz=UTC),
        status="ready",
        attempts=1,
        integrated_lufs=-11.0,
        true_peak_dbtp=-0.2,
    )
    read = AsyncMock(
        return_value=Result(
            code=ResultCode.OK, message="OK", result=[MediaLoudness(measurement=measured)]
        )
    )
    monkeypatch.setattr(AudioLoudnessAccess, "get_media_loudness_async", read)

    song = (await info.MediaInfo.get_async(session=AsyncMock(), public_id="loud-song")).result()
    assert song.loudness is not None
    assert (song.loudness.status, song.loudness.integratedLufs) == ("ready", -11.0)

    # Videos share the file inspection but have no loudness, and a read failure only
    # drops the loudness row.
    outcomes: list[Result[list[MediaLoudness]]] = [
        Result(code=ResultCode.OK, message="OK", result=[]),
        Result(code=ResultCode.GENERAL_ERROR, message="Database down"),
    ]
    for result in outcomes:
        read.return_value = result
        other = (await info.MediaInfo.get_async(session=AsyncMock(), public_id="video")).result()
        assert other.status == "ready" and other.loudness is None
    assert probe.await_count == 1


@pytest.mark.parametrize(
    ("stream", "expected"),
    [
        ({"width": 1440, "height": 1080}, 4 / 3),
        ({"width": 1920, "height": 1080, "display_aspect_ratio": "N/A"}, 16 / 9),
        ({"width": 1920, "height": 1080, "display_aspect_ratio": "0:1"}, 16 / 9),
        # Non-square pixels: stored 4:3, shown 16:9.
        ({"width": 720, "height": 540, "display_aspect_ratio": "16:9"}, 16 / 9),
        # A phone video stored lying down.
        ({"width": 1920, "height": 1080, "side_data_list": [{"rotation": -90}]}, 9 / 16),
        ({"width": 1920, "height": 1080, "side_data_list": [{}, {"rotation": 180}]}, 16 / 9),
        ({"width": 0, "height": 0}, None),
        ({"width": 500, "height": 500, "disposition": {"attached_pic": 1}}, None),
    ],
)
def test_display_aspect_ratio(stream: dict[str, object], expected: float | None) -> None:
    data = {"streams": [{"codec_type": "audio"}, {"codec_type": "video", **stream}]}
    assert info.display_aspect_ratio(data=data) == (
        None if expected is None else pytest.approx(expected)
    )


async def test_local_aspect_ratio_of_an_upload(tmp_path: Path) -> None:
    if shutil.which("ffmpeg") is None or shutil.which("ffprobe") is None:
        pytest.skip("FFmpeg is not installed")
    path = tmp_path / "upload.mp4"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "color=size=48x64:duration=1", str(path)],
        check=True,
    )
    assert await info.read_local_aspect_ratio(path=str(path)) == pytest.approx(3 / 4)
    path.write_bytes(b"not a video")
    assert await info.read_local_aspect_ratio(path=str(path)) is None


@pytest.mark.parametrize(
    ("player", "expected"),
    [
        ({"embedWidth": "8192", "embedHeight": "6144"}, 4 / 3),
        ({"embedWidth": 4608, "embedHeight": 8192}, 9 / 16),
        ({"embedHtml": "<iframe>"}, None),
        ({"embedWidth": "8192", "embedHeight": "0"}, None),
        (None, None),
    ],
)
def test_youtube_aspect_ratio(player: dict[str, object] | None, expected: float | None) -> None:
    ratio = RawYoutubeVideo.from_dict({"id": "v", "player": player}).aspect_ratio
    assert ratio == (None if expected is None else pytest.approx(expected))
