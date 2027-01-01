"""Hear a song or video while the downloader service is still fetching it.

The downloader stores the encoded audio as numbered parts (see liveAudio.py). One
response plays them back to back and waits for the ones that are still to come.
"""

import asyncio
import time
from collections.abc import AsyncGenerator

from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db import db_context
from core.access.downloadAccess import DownloadAccess
from core.access.downloadQueueAccess import DownloadQueueAccess
from core.access.downloadReuseAccess import DownloadReuseAccess
from core.access.downloadStreamAccess import DownloadStreamAccess
from core.access.mediaAccess import MediaAccess
from core.enums.downloadStatusEnum import DownloadStatusEnum
from core.enums.downloadStreamStatusEnum import DownloadStreamStatusEnum
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.framework.downloader.downloader import Downloader
from core.framework.downloader.liveAudio import part_key
from core.framework.models.downloadStreamState import DownloadStreamState
from core.framework.objectFiles import ObjectFiles
from core.responses.downloadStreamResponse import DownloadStreamResponse
from core.responses.startStreamResponse import StartStreamResponse
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)

# Shorter than common proxy timeouts; clients ask again while the answer is "preparing".
READY_WAIT_SECONDS = 15.0
READY_POLL_SECONDS = 0.3
PART_POLL_SECONDS = 0.4
# Long enough for the downloader to move on to another source after a failed transfer.
STALL_SECONDS = 90.0
# With the download finished, live audio that stops growing lost its encoder.
HANDOVER_SECONDS = 10.0
FILE_CHUNK_BYTES = 256 * 1024

_COMPLETED = DownloadStatusEnum.COMPLETED.value
# A retry waits at least half a minute, which is too long to keep a listener waiting.
_FAILED = (
    DownloadStatusEnum.FAILED.value,
    DownloadStatusEnum.CANCELLED.value,
    DownloadStatusEnum.RETRYING.value,
)


def _media_type(path: str) -> str:
    return "video/mp4" if path.endswith(".mp4") else "audio/mpeg"


class DownloadPlayback:
    @staticmethod
    async def start_async(
        session: AsyncSession, user_id: int, media_public_id: str, add_to_library: bool
    ) -> Result[StartStreamResponse]:
        """Download a song or video ahead of everything else, with its audio available meanwhile."""
        media = await MediaAccess.get_media_from_public_id_async(
            session=session,
            public_id=media_public_id,
            media_type_keys=[MediaTypeEnum.SONG, MediaTypeEnum.VIDEO],
        )
        if media.is_not_ok():
            logger.error(f"Song to play is unavailable. {media.info()}")
            return Result(code=media.code(), message=media.message())
        requested = await DownloadStreamAccess.request_play_async(
            session=session, media_public_id=media_public_id, user_id=user_id
        )
        if requested.is_ok():
            notified = await DownloadQueueAccess.notify_async(session=session)
            if notified.is_not_ok():
                logger.error(f"Could not wake the downloader: {notified.info()}")
            await session.commit()
            return DownloadPlayback._started(download_public_id=requested.result())
        if requested.code() != ResultCode.NOT_FOUND:
            logger.error(f"Could not join the running download. {requested.info()}")
            return Result(code=requested.code(), message=requested.message())

        names = await DownloadReuseAccess.candidates_async(
            session=session, public_ids=[media_public_id]
        )
        if names.is_not_ok():
            logger.error(f"Could not read the song to play. {names.info()}")
            return Result(code=names.code(), message=names.message())
        title = names.result()[0].name if names.result() else media_public_id
        queued = await Downloader.download_multiple_medias_async(
            session=session,
            user_id=user_id,
            title=title,
            public_ids=[media_public_id],
            add_to_library=add_to_library,
            play_requested=True,
        )
        if queued.is_not_ok():
            logger.error(f"Could not download the song to play. {queued.info()}")
            return Result(code=queued.code(), message=queued.message())
        group = await DownloadAccess.get_download_group_by_public_id(
            session=session, public_id=queued.result().downloadGroupId, user_id=user_id
        )
        if group.is_not_ok():
            logger.error(f"Could not find the started download. {group.info()}")
            return Result(code=group.code(), message=group.message())
        download = await DownloadStreamAccess.latest_public_id_async(
            session=session, group_id=group.result().id
        )
        if download.is_not_ok():
            logger.error(f"Could not find the started download. {download.info()}")
            return Result(code=download.code(), message=download.message())
        return DownloadPlayback._started(download_public_id=download.result())

    @staticmethod
    def _started(download_public_id: str) -> Result[StartStreamResponse]:
        return Result(
            code=ResultCode.OK,
            message="OK",
            result=StartStreamResponse(downloadPublicId=download_public_id),
        )

    @staticmethod
    async def wait_ready_async(download_public_id: str) -> Result[DownloadStreamResponse]:
        """Answer as soon as the audio can start, or "preparing" after a while."""
        deadline = time.monotonic() + READY_WAIT_SECONDS
        while True:
            found = await DownloadPlayback._state_async(download_public_id=download_public_id)
            if found.is_not_ok():
                return Result(code=found.code(), message=found.message())
            state = found.result()
            response: DownloadStreamResponse | None = None
            if state.status_key == _COMPLETED:
                response = DownloadStreamResponse(status="complete")
            elif DownloadPlayback._is_live(state=state):
                response = DownloadStreamResponse(status="live")
            elif state.status_key in _FAILED:
                response = DownloadStreamResponse(status="failed")
            elif time.monotonic() >= deadline:
                response = DownloadStreamResponse(status="preparing")
            if response is not None:
                return Result(code=ResultCode.OK, message="OK", result=response)
            await asyncio.sleep(READY_POLL_SECONDS)

    @staticmethod
    async def response_async(
        download_public_id: str, range_header: str | None
    ) -> Result[StreamingResponse]:
        """Serve the finished file when there is one, otherwise the audio as it arrives."""
        found = await DownloadPlayback._state_async(download_public_id=download_public_id)
        if found.is_not_ok():
            return Result(code=found.code(), message=found.message())
        state = found.result()
        if state.status_key in _FAILED:
            logger.warning("Requested live audio of a failed download")
            return Result(code=ResultCode.NOT_FOUND, message="Download is not available")
        if state.status_key == _COMPLETED:
            path = await DownloadPlayback._final_path_async(media_public_id=state.media_public_id)
            if path is None:
                return Result(code=ResultCode.NOT_FOUND, message="Downloaded file unavailable")
            # Only a finished file has a length, and with it positions to seek to.
            return await ObjectFiles.stream_async(
                key=path, range_header=range_header, media_type=_media_type(path=path)
            )
        return Result(
            code=ResultCode.OK,
            message="OK",
            result=StreamingResponse(
                DownloadPlayback.audio_async(download_public_id=download_public_id),
                media_type="audio/mpeg",
                # Proxies must pass parts on right away and never keep an unfinished song.
                headers={
                    "Cache-Control": "no-store",
                    "Accept-Ranges": "none",
                    "X-Accel-Buffering": "no",
                },
            ),
        )

    @staticmethod
    async def audio_async(download_public_id: str) -> AsyncGenerator[bytes]:
        """Yield the song from its start, as fast as it becomes available.

        When an attempt fails midway the next one starts over, possibly after the listener
        already heard part of it. Every source is encoded at the same constant bitrate, so
        playback resumes at the same byte of the new one.
        """
        stream: str | None = None
        part = 0
        position = 0
        sent = 0
        moved_at = time.monotonic()
        while True:
            found = await DownloadPlayback._state_async(download_public_id=download_public_id)
            if found.is_not_ok():
                raise RuntimeError(f"Live audio is unavailable. {found.info()}")
            state = found.result()
            if state.stream_public_id != stream:
                stream, part, position = state.stream_public_id, 0, 0
            live = DownloadPlayback._is_live(state=state)
            while live and stream is not None and part < state.part_count:
                data = await ObjectFiles.get_bytes_async(part_key(stream, part))
                part += 1
                skip = max(0, sent - position)
                position += len(data)
                if data[skip:]:
                    yield data[skip:]
                    sent += len(data) - skip
                moved_at = time.monotonic()
            if live and state.stream_status == DownloadStreamStatusEnum.COMPLETE.value:
                return
            idle = time.monotonic() - moved_at
            if state.status_key == _COMPLETED and (not live or idle > HANDOVER_SECONDS):
                async for data in DownloadPlayback._final_audio_async(state=state, offset=sent):
                    yield data
                return
            if state.status_key in _FAILED:
                # Breaking the response off tells the player that the song did not end here.
                raise RuntimeError("The download failed while it was being heard")
            if idle > STALL_SECONDS:
                raise RuntimeError("The download stopped while it was being heard")
            await asyncio.sleep(PART_POLL_SECONDS)

    @staticmethod
    def _is_live(state: DownloadStreamState) -> bool:
        return state.part_count > 0 and state.stream_status in (
            DownloadStreamStatusEnum.ACTIVE.value,
            DownloadStreamStatusEnum.COMPLETE.value,
        )

    @staticmethod
    async def _state_async(download_public_id: str) -> Result[DownloadStreamState]:
        # Short sessions: a listener must not hold a database connection for a whole song.
        async with db_context.session_scope_async() as session:
            found = await DownloadStreamAccess.state_async(
                session=session, download_public_id=download_public_id
            )
        if found.is_not_ok():
            logger.error(f"Could not read live audio. {found.info()}")
        return found

    @staticmethod
    async def _final_path_async(media_public_id: str) -> str | None:
        async with db_context.session_scope_async() as session:
            found = await DownloadReuseAccess.candidates_async(
                session=session, public_ids=[media_public_id]
            )
        if found.is_not_ok():
            logger.error(f"Could not find the finished file. {found.info()}")
            return None
        candidates = found.result()
        return candidates[0].path if candidates else None

    @staticmethod
    async def _final_audio_async(state: DownloadStreamState, offset: int) -> AsyncGenerator[bytes]:
        path = await DownloadPlayback._final_path_async(media_public_id=state.media_public_id)
        if path is None:
            raise RuntimeError("Downloaded file unavailable")
        if _media_type(path=path) != "audio/mpeg":
            # A video's file is encoded differently, so the sound cannot go on from there.
            raise RuntimeError("Live audio ended early; the finished video is available")
        size = int((await asyncio.to_thread(ObjectFiles.metadata, path))["ContentLength"])
        while offset < size:
            data = await ObjectFiles.get_bytes_async(
                key=path, first=offset, last=min(offset + FILE_CHUNK_BYTES, size) - 1
            )
            yield data
            offset += len(data)
