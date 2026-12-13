"""Keep provider media writes behind the core framework boundary."""

import ast
import re
from importlib import import_module
from pathlib import Path
from unittest.mock import AsyncMock

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from core.framework.media.catalogRebuild import CatalogRebuild
from core.framework.media.writer import MediaPublisher
from result import Result, ResultCode
from youtube.access.videoAccess import VideoAccess
from youtube.framework import video
from youtube.framework.coreMedia import core_media as youtube_core_media

BACKEND = Path(__file__).resolve().parents[2]
BUSINESSES = sorted(path.parent.parent.name for path in BACKEND.glob("*/framework/coreMedia.py"))
WRITE_METHOD = re.compile(
    r"^(create|add|update|set|delete|remove|clear|apply|get_or_create|batch_get_or_create|"
    r"assign|disable|enable|insert|upsert|save)"
)
# Access classes whose writes never change catalog data: remote API caches and download state.
NON_CATALOG_ACCESS = re.compile(r"(CacheAccess|^DownloadAccess)$")


def test_every_media_provider_business_has_a_publisher() -> None:
    assert BUSINESSES == [
        "default",
        "radioBrowser",
        "rockit",
        "spotify",
        "spotifyScrapper",
        "youtube",
        "youtubeMusic",
    ]
    publishers = CatalogRebuild.get_publishers()
    assert publishers.is_ok(), publishers.info()
    assert sorted(publisher.business for publisher in publishers.result()) == BUSINESSES


@pytest.mark.parametrize("business", BUSINESSES)
def test_provider_publisher_reads_through_its_own_access(business: str) -> None:
    publisher = import_module(f"{business}.framework.coreMedia").core_media
    assert isinstance(publisher, MediaPublisher) and publisher.business == business
    tree = ast.parse((BACKEND / business / "access/mediaDataAccess.py").read_text())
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


@pytest.mark.parametrize("business", BUSINESSES)
def test_provider_framework_writes_publish_to_core(business: str) -> None:
    """A framework function that writes provider catalog data must also publish it."""
    missing: list[str] = []
    for path in sorted((BACKEND / business / "framework").rglob("*.py")):
        for function in ast.walk(ast.parse(path.read_text())):
            if not isinstance(function, ast.FunctionDef | ast.AsyncFunctionDef):
                continue
            writes: set[str] = set()
            publishes = False
            for node in ast.walk(function):
                if not isinstance(node, ast.Attribute) or not isinstance(node.value, ast.Name):
                    continue
                owner = node.value.id
                if "core_media" in owner:
                    publishes = True
                elif (
                    owner.endswith("Access")
                    and not NON_CATALOG_ACCESS.search(owner)
                    and WRITE_METHOD.match(node.attr)
                ):
                    writes.add(f"{owner}.{node.attr}")
            if writes and not publishes:
                missing.append(f"{path.relative_to(BACKEND)}:{function.lineno} {sorted(writes)}")
    assert missing == []


async def test_video_framework_propagates_core_write_failure(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    source_write = AsyncMock(return_value=ResultCode(code=ResultCode.OK, message="OK"))
    core_write = AsyncMock(
        return_value=Result[bool](code=ResultCode.GENERAL_ERROR, message="Core write failed")
    )
    monkeypatch.setattr(VideoAccess, "update_video_path_async", source_write)
    monkeypatch.setattr(youtube_core_media, "publish_async", core_write)
    session = AsyncMock(spec=AsyncSession)
    result = await video.Video.update_video_path_async(
        session=session, video_id=42, storage_object_id=7
    )
    assert result.is_not_ok() and result.message() == "Core write failed"
    core_write.assert_awaited_once_with(session=session, media_ids=[42])
    session.commit.assert_not_awaited()


async def test_failed_provider_write_skips_core_publish(monkeypatch: pytest.MonkeyPatch) -> None:
    source_write = AsyncMock(return_value=ResultCode(code=ResultCode.GENERAL_ERROR, message="x"))
    core_write = AsyncMock()
    monkeypatch.setattr(VideoAccess, "update_video_path_async", source_write)
    monkeypatch.setattr(youtube_core_media, "publish_async", core_write)
    result = await video.Video.update_video_path_async(
        session=AsyncMock(spec=AsyncSession), video_id=42, storage_object_id=7
    )
    assert result.is_not_ok()
    core_write.assert_not_awaited()
