"""Keep provider media writes behind the core framework boundary."""

import ast
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from result import Result, ResultCode
from youtube.access.videoAccess import VideoAccess
from youtube.framework import video


@pytest.mark.parametrize(
    "provider",
    ["default", "rockit", "spotify", "spotifyScrapper", "youtube", "youtubeMusic", "radioBrowser"],
)
def test_provider_media_writer_calls_core_framework(provider: str) -> None:
    backend = Path(__file__).resolve().parents[2]
    path = backend / provider / "framework/coreMedia.py"
    imports = [
        node.module
        for node in ast.walk(ast.parse(path.read_text()))
        if isinstance(node, ast.ImportFrom)
    ]
    assert "core.framework.media.writer" in imports
    assert not any(module and module.startswith("core.access") for module in imports)
    reader = backend / provider / "access/mediaDataAccess.py"
    tree = ast.parse(reader.read_text())
    assert not any(
        isinstance(node, ast.ImportFrom) and node.module and node.module.startswith("core.access")
        for node in ast.walk(tree)
    )
    assert not any(
        isinstance(node, ast.Constant)
        and isinstance(node.value, str)
        and node.value.lstrip().startswith(("INSERT ", "UPDATE ", "DELETE "))
        for node in ast.walk(tree)
    )


async def test_video_framework_propagates_core_write_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    source_write = AsyncMock(return_value=ResultCode(code=ResultCode.OK, message="OK"))
    core_write = AsyncMock(
        return_value=Result[bool](code=ResultCode.GENERAL_ERROR, message="Core write failed")
    )
    monkeypatch.setattr(VideoAccess, "update_video_path_async", source_write)
    monkeypatch.setattr(video, "update_youtube_core_async", core_write)
    session = AsyncMock(spec=AsyncSession)
    result = await video.Video.update_video_path_async(
        session=session, video_id=42, storage_object_id=7
    )
    assert result.is_not_ok() and result.message() == "Core write failed"
    core_write.assert_awaited_once_with(session=session, media_ids=[42])
    session.commit.assert_not_awaited()
