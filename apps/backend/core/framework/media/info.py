"""Bounded on-demand inspection of registered object-storage media."""

import asyncio
import json
import math
from fractions import Fraction
from typing import Any

from cachetools import TTLCache
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.audioLoudnessAccess import AudioLoudnessAccess
from core.access.mediaAccess import MediaAccess
from core.framework.audio.loudness import describe_measurement
from core.framework.storage import Storage
from core.responses.mediaInfoResponse import AudioStreamInfo, MediaInfoResponse, VideoStreamInfo
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)

NETWORK_PROTOCOLS = "http,https,tcp,tls,crypto"
_cache = TTLCache[str, MediaInfoResponse](maxsize=128, ttl=300)
_slots = asyncio.Semaphore(2)


def _number(value: object) -> float | None:
    try:
        number = float(Fraction(str(value)))
        return number if math.isfinite(number) and number > 0 else None
    except (ValueError, TypeError, ZeroDivisionError, OverflowError):
        return None


def _integer(value: object) -> int | None:
    number = _number(value=value)
    return int(number) if number is not None and number >= 1 else None


def _text(value: object) -> str | None:
    return value if isinstance(value, str) and value not in ("", "unknown", "N/A", "und") else None


def parse_probe(data: dict[str, Any], size_bytes: int) -> MediaInfoResponse:
    """Keep unknown values absent; PCM sample formats do not imply source bit depth."""
    format_info = data.get("format", {})
    duration = _number(value=format_info.get("duration"))
    result = MediaInfoResponse(
        status="ready",
        container=_text(value=format_info.get("format_name")),
        sizeBytes=_integer(value=format_info.get("size")) or size_bytes or None,
        durationMs=round(duration * 1000) if duration else None,
        bitrateBps=_integer(value=format_info.get("bit_rate")),
    )
    for stream in data.get("streams", []):
        codec = _text(value=stream.get("codec_name"))
        depth = _integer(value=stream.get("bits_per_raw_sample")) or _integer(
            value=stream.get("bits_per_sample")
        )
        if stream.get("codec_type") == "audio":
            lossless = None
            if codec and (
                codec.startswith(("pcm_s", "pcm_u", "pcm_f"))
                or codec in ("flac", "alac", "ape", "truehd", "pcm_bluray", "pcm_dvd")
            ):
                lossless = True
            elif codec in ("aac", "mp3", "mp2", "opus", "vorbis", "ac3", "eac3", "wmav2"):
                lossless = False
            result.audioStreams.append(
                AudioStreamInfo(
                    codec=codec,
                    profile=_text(value=stream.get("profile")),
                    sampleRateHz=_integer(value=stream.get("sample_rate")),
                    bitrateBps=_integer(value=stream.get("bit_rate")),
                    bitDepth=depth,
                    channels=_integer(value=stream.get("channels")),
                    channelLayout=_text(value=stream.get("channel_layout")),
                    lossless=lossless,
                    language=_text(value=stream.get("tags", {}).get("language")),
                )
            )
        elif stream.get("codec_type") == "video" and not stream.get("disposition", {}).get(
            "attached_pic"
        ):
            result.videoStreams.append(
                VideoStreamInfo(
                    codec=codec,
                    profile=_text(value=stream.get("profile")),
                    width=_integer(value=stream.get("width")),
                    height=_integer(value=stream.get("height")),
                    frameRate=_number(value=stream.get("avg_frame_rate")),
                    bitrateBps=_integer(value=stream.get("bit_rate")),
                    bitDepth=depth,
                    pixelFormat=_text(value=stream.get("pix_fmt")),
                    aspectRatio=_text(value=stream.get("display_aspect_ratio")),
                    colorSpace=_text(value=stream.get("color_space")),
                    colorTransfer=_text(value=stream.get("color_transfer")),
                    colorPrimaries=_text(value=stream.get("color_primaries")),
                )
            )
    if not result.audioStreams and not result.videoStreams:
        raise ValueError("No media streams found")
    return result


def display_aspect_ratio(data: dict[str, Any]) -> float | None:
    """Width / height of the first video stream as a player shows it, with non-square
    pixels and rotation applied. None when the file has no usable video stream."""
    for stream in data.get("streams", []):
        if stream.get("codec_type") != "video" or stream.get("disposition", {}).get("attached_pic"):
            continue
        width, height = _integer(value=stream.get("width")), _integer(value=stream.get("height"))
        if not width or not height:
            continue
        ratio = width / height
        # FFprobe prints "N/A" or "0:1" when the file does not say.
        across, _, down = str(stream.get("display_aspect_ratio") or "").partition(":")
        if across.isdigit() and down.isdigit() and int(across) and int(down):
            ratio = int(across) / int(down)
        rotation = next(
            (
                abs(int(side_data["rotation"]))
                for side_data in stream.get("side_data_list", [])
                if "rotation" in side_data
            ),
            0,
        )
        return 1 / ratio if rotation % 180 == 90 else ratio
    return None


async def probe(url: str, protocols: str = NETWORK_PROTOCOLS) -> dict[str, Any]:
    """Bound runtime, output, network reads and protocols; never log signed URLs."""
    process = await asyncio.create_subprocess_exec(
        "ffprobe",
        "-v",
        "error",
        "-protocol_whitelist",
        protocols,
        "-rw_timeout",
        "10000000",
        "-probesize",
        "5000000",
        "-analyzeduration",
        "5000000",
        "-show_entries",
        "format=format_name,duration,size,bit_rate:"
        "stream=codec_type,codec_name,profile,sample_rate,bit_rate,bits_per_raw_sample,"
        "bits_per_sample,channels,channel_layout,width,height,avg_frame_rate,pix_fmt,"
        "display_aspect_ratio,color_space,color_transfer,color_primaries:"
        "stream_disposition=attached_pic:stream_tags=language:stream_side_data=rotation",
        "-of",
        "json",
        url,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
    )
    try:
        assert process.stdout is not None
        async with asyncio.timeout(15):
            output = bytearray()
            while chunk := await process.stdout.read(65536):
                output.extend(chunk)
                if len(output) > 1024 * 1024:
                    raise ValueError("Media inspection output exceeded limit")
            if await process.wait() != 0:
                raise ValueError("Media inspection failed")
            return json.loads(output)
    finally:
        if process.returncode is None:
            process.kill()
            await process.wait()


async def read_aspect_ratio(url: str, protocols: str = NETWORK_PROTOCOLS) -> float | None:
    """Displayed width / height of a video file, or None when it cannot be read."""
    try:
        data = await probe(url=url, protocols=protocols)
    except Exception as error:
        # Only the type: the message could hold a signed URL.
        logger.warning(f"Could not inspect a video file: {type(error).__name__}")
        return None
    return display_aspect_ratio(data=data)


async def read_local_aspect_ratio(path: str) -> float | None:
    """Displayed width / height of a video file on this machine."""
    return await read_aspect_ratio(url=f"file:{path}", protocols="file")


class MediaInfo:
    @staticmethod
    async def get_async(session: AsyncSession, public_id: str) -> Result[MediaInfoResponse]:
        storage = await MediaAccess.get_info_storage_async(session=session, public_id=public_id)
        if storage.is_not_ok():
            logger.error(f"Could not resolve media information. {storage.info()}")
            return Result(code=storage.code(), message=storage.message())
        files = storage.result()
        if not files:
            return Result(code=ResultCode.OK, message="OK", result=MediaInfoResponse())
        file = files[0]
        identity = f"{file.public_id}:{file.etag}:{file.size_bytes}:{file.date_updated}"
        info = _cache.get(identity)
        if info is None:
            try:
                async with asyncio.timeout(20), _slots:
                    info = _cache.get(identity)
                    if info is None:
                        url = await Storage.get_inspection_url_async(storage_object=file)
                        info = parse_probe(data=await probe(url=url), size_bytes=file.size_bytes)
                        _cache[identity] = info
            except Exception:
                logger.warning("Could not inspect stored media specifications")
                info = MediaInfoResponse(status="error", sizeBytes=file.size_bytes or None)
        loudness = await AudioLoudnessAccess.get_media_loudness_async(
            session=session, public_id=public_id
        )
        if loudness.is_not_ok():
            # Optional detail: the file specifications are still worth showing.
            logger.warning(f"Could not read media loudness. {loudness.info()}")
        elif loudness.result():
            # Copy: the cached specifications are shared between requests.
            info = info.model_copy(
                update={"loudness": describe_measurement(loudness.result()[0].measurement)}
            )
        return Result(code=ResultCode.OK, message="OK", result=info)
