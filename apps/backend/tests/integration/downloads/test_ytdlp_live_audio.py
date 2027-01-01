"""The YouTube downloader's live audio with the real yt-dlp, fed by a slow local server."""

import asyncio
import shutil
import subprocess
import threading
import time
from collections.abc import Iterator
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import AsyncMock

import pytest

from core.access.db import db_context
from core.access.downloadStreamAccess import DownloadStreamAccess
from core.enums.downloadStatusEnum import DownloadStatusEnum
from core.framework.downloader.baseDownload import BaseDownload
from core.framework.downloader.downloadPlayback import DownloadPlayback
from core.framework.downloader.downloadWorker import DownloadWorker
from tests.integration.downloads.fakeProvider import FakeProvider, create_song
from youtube.framework import youtubeDownloader
from youtube.framework.youtubeDownloader import YouTubeDownloader
from youtube.framework.ytdlpStrategies import YtdlpStrategy

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg is not installed"),
]

SECONDS = 20
CHUNKS = 30


class SlowServer(ThreadingHTTPServer):
    """Takes several seconds to send one audio file."""

    data = b""
    finished = False
    sent = 0


class _Handler(BaseHTTPRequestHandler):
    server: SlowServer  # pyright: ignore[reportIncompatibleVariableOverride]

    def do_GET(self) -> None:  # noqa: N802
        data = self.server.data
        self.send_response(200)
        self.send_header("Content-Type", "audio/webm")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if self.command == "HEAD":
            return
        size = len(data) // CHUNKS + 1
        try:
            for offset in range(0, len(data), size):
                self.wfile.write(data[offset : offset + size])
                self.server.sent = offset
                time.sleep(0.1)
            self.server.finished = True
        except OSError:
            return

    do_HEAD = do_GET  # noqa: N815

    def log_message(self, format: str, *args: object) -> None:
        return


@pytest.fixture
def server(tmp_path: Path) -> Iterator[SlowServer]:
    path = tmp_path / "source.webm"
    subprocess.run(
        ["ffmpeg", "-v", "error", "-f", "lavfi", "-i"]
        + [f"anoisesrc=d={SECONDS}:c=pink:r=48000", "-c:a", "libopus", str(path)],
        check=True,
    )
    slow = SlowServer(("127.0.0.1", 0), _Handler)
    slow.data = path.read_bytes()
    thread = threading.Thread(target=slow.serve_forever, daemon=True)
    thread.start()
    yield slow
    slow.shutdown()
    slow.server_close()
    thread.join()


class VideoServer(ThreadingHTTPServer):
    """Offers a video like YouTube does, with its picture and sound apart."""

    files: dict[str, bytes] = {}
    requested: list[str] = []


class _VideoHandler(BaseHTTPRequestHandler):
    server: VideoServer  # pyright: ignore[reportIncompatibleVariableOverride]

    def do_GET(self) -> None:  # noqa: N802
        name = self.path.strip("/")
        data = self.server.files[name]
        self.send_response(200)
        is_manifest = name.endswith(".mpd")
        self.send_header("Content-Type", "application/dash+xml" if is_manifest else "video/mp4")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        if self.command == "HEAD":
            return
        if not is_manifest:
            self.server.requested.append(name)
            time.sleep(0.1)
        self.wfile.write(data)

    do_HEAD = do_GET  # noqa: N815

    def log_message(self, format: str, *args: object) -> None:
        return


@pytest.fixture
def video_server(tmp_path: Path) -> Iterator[VideoServer]:
    folder = tmp_path / "dash"
    folder.mkdir()
    # fmt: off
    subprocess.run(
        ["ffmpeg", "-v", "error",
         "-f", "lavfi", "-i", f"color=c=blue:s=1280x720:r=10:d={SECONDS}",
         "-f", "lavfi", "-i", f"anoisesrc=d={SECONDS}:c=pink:r=48000",
         "-c:v", "libx264", "-preset", "ultrafast", "-g", "10", "-c:a", "aac",
         "-f", "dash", "-seg_duration", "1", "-init_seg_name", "init-$RepresentationID$.m4s",
         "-media_seg_name", "part-$RepresentationID$-$Number$.m4s", str(folder / "video.mpd")],
        check=True,
    )
    # fmt: on
    slow = VideoServer(("127.0.0.1", 0), _VideoHandler)
    slow.files = {path.name: path.read_bytes() for path in folder.iterdir()}
    slow.requested = []
    thread = threading.Thread(target=slow.serve_forever, daemon=True)
    thread.start()
    yield slow
    slow.shutdown()
    slow.server_close()
    thread.join()


@pytest.fixture
def source(
    provider: FakeProvider, server: SlowServer, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> FakeProvider:
    monkeypatch.setenv("NO_PROXY", "127.0.0.1")
    monkeypatch.setenv("no_proxy", "127.0.0.1")
    monkeypatch.setattr(youtubeDownloader, "TEMP_PATH", str(tmp_path / "temp"))
    monkeypatch.setattr(
        youtubeDownloader.PotProvider, "check_health_async", AsyncMock(return_value=healthy())
    )
    monkeypatch.setattr(youtubeDownloader.youtube_gate, "pace_async", AsyncMock())
    monkeypatch.setattr(
        youtubeDownloader, "build_strategies", lambda: [YtdlpStrategy(name="direct")]
    )

    async def transfer(download: BaseDownload) -> bytes:
        result = await YouTubeDownloader.download_as_mp3_async(
            youtube_url=f"http://127.0.0.1:{server.server_port}/song.webm",
            download_id=download.download_id,
            user_id=download.user_id,
            public_id=download.public_id,
            title="Song",
            artist="Artist",
            filename=f"song-{download.download_id}",
        )
        assert result.is_ok(), result.info()
        return Path(result.result()["filepath"]).read_bytes()

    provider.transfer = transfer
    return provider


async def test_a_video_is_heard_before_its_picture_arrives(
    source: FakeProvider, video_server: VideoServer
) -> None:
    async def transfer(download: BaseDownload) -> bytes:
        result = await YouTubeDownloader.download_as_mp4_async(
            youtube_url=f"http://127.0.0.1:{video_server.server_port}/video.mpd",
            download_id=download.download_id,
            user_id=download.user_id,
            public_id=download.public_id,
            title="Video",
            artist="Artist",
            filename=f"video-{download.download_id}",
        )
        assert result.is_ok(), result.info()
        path = result.result()["filepath"]
        streams = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "stream=codec_type",
                "-of",
                "csv=p=0",
                path,
            ],
            capture_output=True,
            check=True,
            text=True,
        ).stdout.split()
        assert sorted(streams) == ["audio", "video"]
        return Path(path).read_bytes()

    source.transfer = transfer
    worker, download_id = await start(await create_song(1))
    async with asyncio.timeout(20):
        ready = await DownloadPlayback.wait_ready_async(download_public_id=download_id)
    assert ready.result().status == "live"
    assert not [name for name in video_server.requested if name.startswith("part-0")]
    heard = bytearray()
    async with asyncio.timeout(30):
        async for data in DownloadPlayback.audio_async(download_public_id=download_id):
            heard += data
    await worker.wait_idle_async()
    assert [name for name in video_server.requested if name.startswith("part-0")]
    assert len(heard) == pytest.approx(SECONDS * 24_000, rel=0.02)
    async with db_context.session_scope_async() as session:
        state = await DownloadStreamAccess.state_async(
            session=session, download_public_id=download_id
        )
    assert state.result().status_key == DownloadStatusEnum.COMPLETED.value


def healthy() -> object:
    from result import ResultCode

    return ResultCode(code=ResultCode.OK, message="OK")


async def start(song: str) -> tuple[DownloadWorker, str]:
    async with db_context.session_scope_async() as session:
        started = await DownloadPlayback.start_async(
            session=session, user_id=1, media_public_id=song, add_to_library=False
        )
    worker = DownloadWorker(max_downloads=1)
    await worker.run_once_async()
    return worker, started.result().downloadPublicId


async def test_a_song_plays_during_its_transfer(source: FakeProvider, server: SlowServer) -> None:
    worker, download_id = await start(await create_song(1))
    async with asyncio.timeout(20):
        ready = await DownloadPlayback.wait_ready_async(download_public_id=download_id)
    assert ready.result().status == "live"
    assert not server.finished
    heard = bytearray()
    async with asyncio.timeout(30):
        async for data in DownloadPlayback.audio_async(download_public_id=download_id):
            if not heard:
                assert not server.finished
            heard += data
    await worker.wait_idle_async()
    assert server.finished
    assert len(heard) == pytest.approx(SECONDS * 24_000, rel=0.02)


async def test_stopping_the_worker_stops_the_transfer(
    source: FakeProvider, server: SlowServer
) -> None:
    worker, _ = await start(await create_song(1))
    async with asyncio.timeout(20):
        while server.sent == 0:
            await asyncio.sleep(0.05)
    await worker.stop_async()
    # The thread notices at its next progress report.
    await asyncio.sleep(CHUNKS * 0.1 + 1)
    assert not server.finished
