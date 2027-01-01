"""Publish a download's audio while it is still being downloaded.

The provider's downloader appends to a growing file. Once somebody asks to hear the
download, this follows that file, encodes it as MP3 and stores the result as small
numbered parts that the backend plays back to back (see downloadPlayback.py).

The stored parts are temporary. They never replace the finished file, and a failure
here never fails the download.
"""

import asyncio
import os
import time
from asyncio.subprocess import DEVNULL, PIPE, Process
from typing import Any, BinaryIO

from core.access.db import db_context
from core.access.downloadStreamAccess import DownloadStreamAccess
from core.enums.downloadStreamStatusEnum import DownloadStreamStatusEnum
from core.framework.objectFiles import ObjectFiles
from logger import getLogger

logger = getLogger(__name__)

# The bitrate of finished files, so a byte offset means the same moment in both.
BITRATE_KBPS = 192
# A part is stored when it reaches this size or has been collecting for PART_SECONDS.
PART_BYTES = 256 * 1024
PART_SECONDS = 1.0
READ_BYTES = 64 * 1024
# How often the source file is checked for new audio, and the database for a listener.
FOLLOW_SECONDS = 0.1
REQUEST_POLL_SECONDS = 1.0


def part_key(stream_public_id: str, index: int) -> str:
    return f"live/{stream_public_id}/{index:05d}.mp3"


class _Attempt:
    """One pass of the downloader writing one file."""

    def __init__(self) -> None:
        self.source: BinaryIO | None = None
        self.finished = False
        self.closed = False
        self.task: asyncio.Task[None] | None = None


class LiveAudio:
    # Streams outlive the download call that started them while the last parts are stored.
    _tasks: set[asyncio.Task[None]] = set()

    def __init__(self, download_id: int) -> None:
        self._download_id = download_id
        self._loop = asyncio.get_running_loop()
        self._attempt: _Attempt | None = None

    def begin_attempt(self) -> None:
        """Expect a new file. The previous attempt must have been aborted."""
        self._attempt = _Attempt()

    def on_progress(self, progress: dict[str, Any]) -> None:
        """Follow the file named by a yt-dlp progress event. Called from its thread."""
        attempt = self._attempt
        if attempt is None or attempt.closed or attempt.finished:
            return
        # A video's picture can come as a file of its own; only follow one with sound.
        if progress.get("info_dict", {}).get("acodec") == "none":
            return
        if progress.get("status") == "finished":
            attempt.finished = True
        if attempt.source is not None:
            return
        for name in ("tmpfilename", "filename"):
            try:
                # Kept open: the downloader renames and later deletes this file.
                attempt.source = open(progress[name], "rb", buffering=0)
            except (KeyError, TypeError, OSError):
                continue
            self._loop.call_soon_threadsafe(self._start, attempt)
            return

    async def abort_attempt_async(self) -> None:
        """Discard a failed attempt's audio so listeners wait for the next one."""
        attempt, self._attempt = self._attempt, None
        if attempt is None:
            return
        attempt.closed = True
        if attempt.task is not None:
            attempt.task.cancel()
            await asyncio.gather(attempt.task, return_exceptions=True)
        elif attempt.source is not None:
            attempt.source.close()

    def finish(self) -> None:
        """The file is complete. A stream with listeners still runs to its end."""
        attempt, self._attempt = self._attempt, None
        if attempt is not None:
            attempt.finished = True
            attempt.closed = True

    def _start(self, attempt: _Attempt) -> None:
        if attempt.source is None:
            return
        if attempt.closed and not attempt.finished:
            attempt.source.close()
            return
        attempt.task = asyncio.create_task(
            self._publish_async(attempt=attempt, source=attempt.source), name="Live audio"
        )
        LiveAudio._tasks.add(attempt.task)
        attempt.task.add_done_callback(LiveAudio._tasks.discard)

    async def _publish_async(self, attempt: _Attempt, source: BinaryIO) -> None:
        stream_id: int | None = None
        status = DownloadStreamStatusEnum.ABORTED
        try:
            if not await self._wait_for_listener_async(attempt=attempt):
                return
            async with db_context.session_scope_async() as session:
                created = await DownloadStreamAccess.create_async(
                    session=session, download_id=self._download_id
                )
            if created.is_not_ok():
                logger.error(f"Could not create live audio. {created.info()}")
                return
            stream_id = created.result().id
            await self._encode_async(
                attempt=attempt,
                source=source,
                stream_id=stream_id,
                stream_public_id=created.result().public_id,
            )
            status = DownloadStreamStatusEnum.COMPLETE
        except Exception:
            logger.exception("Live audio stopped; listeners continue with the finished file")
        finally:
            source.close()
            if stream_id is not None:
                async with db_context.session_scope_async() as session:
                    ended = await DownloadStreamAccess.set_status_async(
                        session=session, stream_id=stream_id, status=status
                    )
                if ended.is_not_ok():
                    logger.error(f"Could not end live audio. {ended.info()}")

    async def _wait_for_listener_async(self, attempt: _Attempt) -> bool:
        """Encoding costs CPU and storage, so wait until somebody wants to listen."""
        while True:
            closed = attempt.closed
            async with db_context.session_scope_async() as session:
                requested = await DownloadStreamAccess.is_play_requested_async(
                    session=session, download_id=self._download_id
                )
            if requested.is_not_ok():
                logger.error(f"Could not check for listeners. {requested.info()}")
                return False
            if requested.result():
                return True
            if closed:
                return False
            await asyncio.sleep(REQUEST_POLL_SECONDS)

    async def _encode_async(
        self, attempt: _Attempt, source: BinaryIO, stream_id: int, stream_public_id: str
    ) -> None:
        # fmt: off
        process = await asyncio.create_subprocess_exec(
            "ffmpeg", "-nostdin", "-v", "error", "-i", "pipe:0",
            "-map", "0:a:0", "-vn", "-codec:a", "libmp3lame", "-b:a", f"{BITRATE_KBPS}k",
            # No header that would describe a length nobody knows yet.
            "-write_xing", "0", "-id3v2_version", "0", "-flush_packets", "1",
            "-f", "mp3", "pipe:1",
            stdin=PIPE, stdout=PIPE, stderr=DEVNULL,
        )
        # fmt: on
        feeder = asyncio.create_task(self._feed_async(attempt, source, process))
        try:
            await self._store_parts_async(
                process=process, stream_id=stream_id, stream_public_id=stream_public_id
            )
            await feeder
            if await process.wait() != 0:
                raise RuntimeError(f"ffmpeg exited with status {process.returncode}")
        finally:
            feeder.cancel()
            await asyncio.gather(feeder, return_exceptions=True)
            if process.returncode is None:
                process.kill()
                # Reading the rest also closes the pipe, which waiting alone would not.
                await process.communicate()

    @staticmethod
    async def _feed_async(attempt: _Attempt, source: BinaryIO, process: Process) -> None:
        """Copy the growing source file into the encoder until the download finishes."""
        assert process.stdin is not None
        try:
            while True:
                # Read the flag first: data written before it was set is then never missed.
                finished = attempt.finished
                data = await asyncio.to_thread(source.read, READ_BYTES)
                if data:
                    process.stdin.write(data)
                    await process.stdin.drain()
                elif os.fstat(source.fileno()).st_size < source.tell():
                    raise RuntimeError("The download started over")
                elif finished:
                    return
                else:
                    await asyncio.sleep(FOLLOW_SECONDS)
        except (BrokenPipeError, ConnectionResetError):
            # The encoder's exit status reports the reason.
            return
        finally:
            process.stdin.close()

    @staticmethod
    async def _store_parts_async(process: Process, stream_id: int, stream_public_id: str) -> None:
        """Store encoded audio part by part, announcing each one after it is readable."""
        assert process.stdout is not None
        buffer = bytearray()
        part_count = 0
        since = time.monotonic()
        ended = False
        reading: asyncio.Task[bytes] | None = None
        try:
            while not ended:
                reading = reading or asyncio.create_task(process.stdout.read(READ_BYTES))
                remaining = max(0.0, PART_SECONDS - (time.monotonic() - since))
                done, _ = await asyncio.wait({reading}, timeout=remaining if buffer else None)
                if done:
                    data = reading.result()
                    reading = None
                    ended = not data
                    buffer += data
                due = len(buffer) >= PART_BYTES or time.monotonic() - since >= PART_SECONDS
                if buffer and (due or ended or part_count == 0):
                    await ObjectFiles.put_bytes_async(
                        key=part_key(stream_public_id, part_count),
                        data=bytes(buffer),
                        content_type="audio/mpeg",
                    )
                    buffer.clear()
                    part_count += 1
                    async with db_context.session_scope_async() as session:
                        stored = await DownloadStreamAccess.set_part_count_async(
                            session=session, stream_id=stream_id, part_count=part_count
                        )
                    if stored.is_not_ok():
                        raise RuntimeError(f"Could not announce live audio. {stored.info()}")
                    since = time.monotonic()
        finally:
            if reading is not None:
                reading.cancel()
                await asyncio.gather(reading, return_exceptions=True)
        if part_count == 0:
            raise RuntimeError("The encoder produced no audio")
