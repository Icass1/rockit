"""Hearing a song while its file is still growing, with a real encoder."""

import asyncio
import shutil
import subprocess
from collections.abc import Callable
from pathlib import Path

import pytest

from core.access.db import db_context
from core.framework.downloader import downloadPlayback, liveAudio
from core.framework.downloader.baseDownload import BaseDownload
from core.framework.downloader.downloadPlayback import DownloadPlayback
from core.framework.downloader.downloadWorker import DownloadWorker
from core.framework.downloader.liveAudio import LiveAudio
from result import ResultCode
from tests.fake_object_store import FakeObjectStore
from tests.integration.downloads.fakeProvider import FakeProvider, create_song

pytestmark = [
    pytest.mark.integration,
    pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg is not installed"),
]

SECONDS = 20
# 192 kbit/s, give or take the encoder's delay and padding.
EXPECTED_BYTES = pytest.approx(SECONDS * 24_000, rel=0.02)


def _ffmpeg(*arguments: str, data: bytes | None = None) -> bytes:
    return subprocess.run(
        ["ffmpeg", "-v", "error", *arguments], input=data, capture_output=True, check=True
    ).stdout


@pytest.fixture(scope="module")
def source(tmp_path_factory: pytest.TempPathFactory) -> bytes:
    """What YouTube usually sends: Opus in WebM."""
    path = tmp_path_factory.mktemp("source") / "song.webm"
    _ffmpeg(
        "-f", "lavfi", "-i", f"anoisesrc=d={SECONDS}:c=pink:r=48000", "-c:a", "libopus", str(path)
    )  # fmt: skip
    return path.read_bytes()


@pytest.fixture
def finished(source: bytes) -> bytes:
    return _ffmpeg("-i", "pipe:0", "-b:a", "192k", "-f", "mp3", "pipe:1", data=source)


@pytest.fixture(autouse=True)
def quick(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(liveAudio, "PART_SECONDS", 0.1)
    monkeypatch.setattr(liveAudio, "REQUEST_POLL_SECONDS", 0.1)
    monkeypatch.setattr(downloadPlayback, "PART_POLL_SECONDS", 0.05)


async def play(song: str) -> str:
    async with db_context.session_scope_async() as session:
        started = await DownloadPlayback.start_async(
            session=session, user_id=1, media_public_id=song, add_to_library=False
        )
    assert started.is_ok(), started.info()
    return started.result().downloadPublicId


async def status(download_id: str) -> str:
    ready = await DownloadPlayback.wait_ready_async(download_public_id=download_id)
    assert ready.is_ok(), ready.info()
    return ready.result().status


async def listen(download_id: str, heard: bytearray) -> None:
    async for data in DownloadPlayback.audio_async(download_public_id=download_id):
        heard += data


def duration(data: bytes) -> float:
    return len(_ffmpeg("-i", "pipe:0", "-f", "s16le", "-ac", "1", "pipe:1", data=data)) / 96_000


async def write(live: LiveAudio, path: Path, data: bytes) -> None:
    """Report a growing file the way yt-dlp's hook does, from another thread."""
    with path.open("ab") as file:
        file.write(data)
    await asyncio.to_thread(
        live.on_progress, {"status": "downloading", "tmpfilename": str(path), "filename": "x"}
    )


async def run(provider: FakeProvider, song: str) -> tuple[DownloadWorker, str]:
    download_id = await play(song)
    worker = DownloadWorker(max_downloads=1)
    await worker.run_once_async()
    return worker, download_id


async def live_audio_ended() -> None:
    await asyncio.gather(*LiveAudio._tasks)  # pyright: ignore[reportPrivateUsage]


async def until(check: Callable[[], bool]) -> None:
    async with asyncio.timeout(15):
        while not check():
            await asyncio.sleep(0.02)


async def test_audio_is_heard_before_the_download_ends(
    provider: FakeProvider, tmp_path: Path, source: bytes, finished: bytes
) -> None:
    rest = asyncio.Event()

    async def transfer(download: BaseDownload) -> bytes:
        live = LiveAudio(download_id=download.download_id)
        live.begin_attempt()
        path = tmp_path / "song.part"
        await write(live, path, source[: len(source) // 2])
        await rest.wait()
        await write(live, path, source[len(source) // 2 :])
        path.rename(tmp_path / "song.webm")
        live.finish()
        (tmp_path / "song.webm").unlink()
        return finished

    provider.transfer = transfer
    worker, download_id = await run(provider, await create_song(1))
    async with asyncio.timeout(15):
        assert await status(download_id) == "live"
    heard = bytearray()
    listener = asyncio.create_task(listen(download_id, heard))
    await until(lambda: len(heard) > SECONDS * 24_000 * 0.4)
    assert not rest.is_set() and not listener.done()
    assert duration(bytes(heard)) > SECONDS * 0.4

    rest.set()
    async with asyncio.timeout(15):
        await listener
    await worker.wait_idle_async()
    assert len(heard) == EXPECTED_BYTES
    assert duration(bytes(heard)) == pytest.approx(SECONDS, abs=0.2)


async def test_another_attempt_continues_where_the_listener_was(
    provider: FakeProvider, tmp_path: Path, source: bytes, finished: bytes
) -> None:
    heard = bytearray()

    async def transfer(download: BaseDownload) -> bytes:
        live = LiveAudio(download_id=download.download_id)
        live.begin_attempt()
        await write(live, tmp_path / "first", source[: len(source) // 2])
        await until(lambda: len(heard) > SECONDS * 24_000 * 0.4)
        await live.abort_attempt_async()
        live.begin_attempt()
        await write(live, tmp_path / "second", source)
        live.finish()
        return finished

    provider.transfer = transfer
    worker, download_id = await run(provider, await create_song(1))
    async with asyncio.timeout(20):
        await listen(download_id, heard)
    await worker.wait_idle_async()
    assert len(heard) == EXPECTED_BYTES
    assert duration(bytes(heard)) == pytest.approx(SECONDS, abs=0.2)


async def test_a_broken_encoder_hands_over_to_the_finished_file(
    provider: FakeProvider, tmp_path: Path, source: bytes, finished: bytes
) -> None:
    heard = bytearray()

    async def transfer(download: BaseDownload) -> bytes:
        live = LiveAudio(download_id=download.download_id)
        live.begin_attempt()
        await write(live, tmp_path / "song", source[: len(source) // 2])
        await until(lambda: len(heard) > SECONDS * 24_000 * 0.4)
        await live.abort_attempt_async()
        return finished

    provider.transfer = transfer
    worker, download_id = await run(provider, await create_song(1))
    async with asyncio.timeout(20):
        await listen(download_id, heard)
    await worker.wait_idle_async()
    assert len(heard) == len(finished)
    assert duration(bytes(heard)) == pytest.approx(SECONDS, abs=0.2)


async def test_a_failed_download_breaks_the_audio_off(
    provider: FakeProvider, tmp_path: Path, source: bytes
) -> None:
    heard = bytearray()

    async def transfer(download: BaseDownload) -> ResultCode:
        live = LiveAudio(download_id=download.download_id)
        live.begin_attempt()
        await write(live, tmp_path / "song", source[: len(source) // 2])
        await until(lambda: len(heard) > 0)
        await live.abort_attempt_async()
        return ResultCode(code=ResultCode.NOT_FOUND, message="Removed")

    provider.transfer = transfer
    worker, download_id = await run(provider, await create_song(1))
    with pytest.raises(RuntimeError, match="failed"):
        async with asyncio.timeout(20):
            await listen(download_id, heard)
    await worker.wait_idle_async()
    assert await status(download_id) == "failed"


async def test_audio_is_only_encoded_for_a_listener(
    provider: FakeProvider,
    object_store: FakeObjectStore,
    tmp_path: Path,
    source: bytes,
    finished: bytes,
) -> None:
    """A playlist download stays cheap until someone presses play on one of its songs."""
    from core.framework.downloader.downloader import Downloader

    rest = asyncio.Event()

    async def transfer(download: BaseDownload) -> bytes:
        live = LiveAudio(download_id=download.download_id)
        live.begin_attempt()
        await write(live, tmp_path / "song", source)
        await rest.wait()
        live.finish()
        return finished

    provider.transfer = transfer
    song = await create_song(1)
    async with db_context.session_scope_async() as session:
        queued = await Downloader.download_multiple_medias_async(
            session=session, user_id=2, title="Playlist", public_ids=[song]
        )
    assert queued.is_ok()
    worker = DownloadWorker(max_downloads=1)
    await worker.run_once_async()
    await asyncio.sleep(0.5)
    assert object_store.objects == {}

    # The running download is joined, not repeated.
    download_id = await play(song)
    async with asyncio.timeout(15):
        assert await status(download_id) == "live"
    rest.set()
    heard = bytearray()
    async with asyncio.timeout(15):
        await listen(download_id, heard)
    await worker.wait_idle_async()
    assert provider.started == [song]
    assert len(heard) == EXPECTED_BYTES


async def test_a_finished_song_supports_seeking(provider: FakeProvider) -> None:
    worker, download_id = await run(provider, await create_song(1))
    await worker.wait_idle_async()
    assert await status(download_id) == "complete"
    response = await DownloadPlayback.response_async(
        download_public_id=download_id, range_header="bytes=1-3"
    )
    assert response.result().status_code == 206
    assert b"".join([bytes(chunk) async for chunk in response.result().body_iterator]) == b"udi"  # pyright: ignore[reportArgumentType]


async def test_old_live_audio_is_removed(
    provider: FakeProvider,
    object_store: FakeObjectStore,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    source: bytes,
    finished: bytes,
) -> None:
    from datetime import timedelta

    from core.framework.downloader import downloadWorker

    async def transfer(download: BaseDownload) -> bytes:
        live = LiveAudio(download_id=download.download_id)
        live.begin_attempt()
        await write(live, tmp_path / "song", source)
        live.finish()
        return finished

    provider.transfer = transfer
    worker, download_id = await run(provider, await create_song(1))
    async with asyncio.timeout(15):
        await listen(download_id, bytearray())
    await worker.wait_idle_async()
    await live_audio_ended()
    await DownloadWorker.clean_streams_async()
    assert any(key.startswith("live/") for key in object_store.objects)
    monkeypatch.setattr(downloadWorker, "STREAM_RETENTION", timedelta(0))
    await DownloadWorker.clean_streams_async()
    assert [key.split("/")[0] for key in object_store.objects] == ["songs"]
    # A late listener gets the finished file.
    heard = bytearray()
    await listen(download_id, heard)
    assert heard == finished
