"""Somebody waiting to hear a download skips the delays that protect bulk downloads."""

import asyncio
import time

import pytest

from core.framework.downloader.listener import listener_waiting
from youtube.framework import youtubeGate
from youtube.framework.youtubeGate import YoutubeGate
from youtube.framework.ytdlpOptions import build_download_opts, video_format_selector


async def _as_listener(gate: YoutubeGate) -> float:
    listener_waiting.set(True)
    started = time.monotonic()
    await gate.pace_async()
    return time.monotonic() - started


async def test_a_listener_does_not_wait_behind_bulk_downloads(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(youtubeGate, "YOUTUBE_MIN_REQUEST_INTERVAL_SECONDS", 0.3)
    gate = YoutubeGate()
    await gate.pace_async()
    bulk = asyncio.create_task(gate.pace_async())
    await asyncio.sleep(0)
    assert await asyncio.create_task(_as_listener(gate)) < 0.1
    await bulk

    gate.record_block()
    assert await asyncio.create_task(_as_listener(gate)) > 0.3


def test_only_a_listener_drops_the_sleeps_and_gets_the_sound_first() -> None:
    bulk = build_download_opts(format_type="mp4", output_template="x")
    assert bulk["sleep_interval"] == 1
    assert video_format_selector(minimum_height=720).startswith("bestvideo*")
    token = listener_waiting.set(True)
    try:
        urgent = build_download_opts(format_type="mp4", output_template="x")
        assert not [key for key in urgent if "sleep_interval" in key]
        assert video_format_selector(minimum_height=720).startswith("bestaudio")
        # The fallback for small videos must still see streams that combine both.
        assert video_format_selector().startswith("bestvideo*")
    finally:
        listener_waiting.reset(token)
