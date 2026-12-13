"""Keep core independent of installed providers and exercise extension contracts."""

import ast
from pathlib import Path
from unittest.mock import AsyncMock, Mock

import pytest
from sqlalchemy import select
from sqlalchemy.dialects import postgresql
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.shared_metadata import shared_metadata
from core.access.downloadBrowseAccess import DownloadBrowseAccess
from core.access.mediaFiles import MediaFiles
from core.framework import providers
from core.framework.downloader.downloadsManager import DownloadsManager
from core.framework.media.media import Media
from core.framework.models.media import MediaModel
from core.framework.provider.baseMediaProvider import BaseMediaProvider
from result import Result, ResultCode

pytestmark = pytest.mark.unit


def test_core_has_no_concrete_provider_imports_or_schema_names() -> None:
    backend = Path(__file__).resolve().parents[2]
    concrete = {
        p.name
        for p in backend.iterdir()
        if p.name != "core" and (p / "framework/provider").is_dir()
    }
    schemas = {
        table.schema
        for table in shared_metadata.tables.values()
        if table.schema and table.schema != "core"
    }
    assert schemas
    for path in (backend / "core").rglob("*.py"):
        tree = ast.parse(path.read_text())
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom):
                module = node.module or ""
                assert not any(module.startswith(f"{name}.") for name in concrete), path
                if module == "backend":
                    assert not any(alias.name in concrete for alias in node.names), path
            elif isinstance(node, ast.Import):
                assert not any(
                    alias.name.startswith(f"{name}.") for alias in node.names for name in concrete
                ), path
            elif isinstance(node, ast.Constant) and isinstance(node.value, str):
                assert not any(node.value.startswith(f"{schema}.") for schema in schemas), path


def test_media_file_queries_read_core_tables() -> None:
    files = MediaFiles.files()
    assert set(files.c.keys()) == {"id", "path", "name"}
    tags = MediaFiles.audio_tags([1, 2])
    assert set(tags.selected_columns.keys()) == {
        "id",
        "artists",
        "album",
        "album_artists",
        "date",
        "track",
        "disc",
        "isrc",
        "image_id",
    }
    metadata = DownloadBrowseAccess.metadata(manageable_provider_ids=[3])
    assert set(metadata.c.keys()) == {"id", "name", "image_id", "manageable"}
    for statement in (select(files), tags, select(metadata)):
        sql = str(statement.compile(dialect=postgresql.dialect()))
        assert "core." in sql


async def test_playlist_operations_route_to_the_owning_provider(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    provider = BaseMediaProvider()
    provider.set_info(501, "Custom playlists")
    add = AsyncMock(return_value=Result(code=ResultCode.OK, message="OK", result=True))
    expand = AsyncMock(return_value=Result(code=ResultCode.OK, message="OK", result=True))
    monkeypatch.setattr(provider, "add_media_to_playlist_async", add)
    monkeypatch.setattr(provider, "set_media_expanded_async", expand)
    monkeypatch.setattr(providers, "_providers", [provider])
    monkeypatch.setattr(
        Media,
        "get_media_from_public_id_async",
        AsyncMock(
            return_value=Result(
                code=ResultCode.OK,
                message="OK",
                result=MediaModel(id=5, public_id="list", provider_id=501),
            )
        ),
    )
    session = AsyncMock(spec=AsyncSession)
    assert (await providers.add_media_to_playlist_async(session, "list", 9, "song")).is_ok()
    assert (await providers.set_media_expanded_async(session, 9, "list", "song", True)).is_ok()
    add.assert_awaited_once_with(
        session=session, playlist_public_id="list", user_id=9, media_public_id="song"
    )
    expand.assert_awaited_once_with(
        session=session,
        playlist_public_id="list",
        user_id=9,
        media_public_id="song",
        is_expanded=True,
    )


async def test_missing_or_read_only_playlist_provider_is_handled(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        Media,
        "get_media_from_public_id_async",
        AsyncMock(
            return_value=Result(
                code=ResultCode.OK,
                message="OK",
                result=MediaModel(id=5, public_id="list", provider_id=501),
            )
        ),
    )
    session = AsyncMock(spec=AsyncSession)
    monkeypatch.setattr(providers, "_providers", [])
    result = await providers.add_media_to_playlist_async(session, "list", 9, "song")
    assert result.code() == ResultCode.NOT_FOUND
    provider = BaseMediaProvider()
    provider.set_info(501, "Read only")
    monkeypatch.setattr(providers, "_providers", [provider])
    result = await providers.add_media_to_playlist_async(session, "list", 9, "song")
    assert result.code() == ResultCode.NOT_IMPLEMENTED


async def test_provider_controls_concurrency_without_a_known_name(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    provider = Mock(spec=BaseMediaProvider)
    provider.get_name.return_value = "New source"
    provider.download_concurrency_limit.return_value = 1
    monkeypatch.setattr(providers, "find_provider", Mock(return_value=provider))
    manager = DownloadsManager()
    get_semaphore = (
        manager._get_provider_semaphore  # pyright: ignore[reportPrivateUsage]
    )
    semaphore = get_semaphore(501)
    await semaphore.acquire()
    assert semaphore.locked()
    semaphore.release()


async def test_cleared_files_are_reported_to_each_provider_once(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from types import SimpleNamespace

    from core.framework.downloader.downloadBrowser import DownloadBrowser

    first, failing, later = BaseMediaProvider(), BaseMediaProvider(), BaseMediaProvider()
    first.set_info(1, "First")
    failing.set_info(2, "Failing")
    later.set_info(3, "Later")
    first_clear = AsyncMock(return_value=Result(code=ResultCode.OK, message="OK", result=True))
    failing_clear = AsyncMock(
        return_value=Result(code=ResultCode.BAD_REQUEST, message="Cannot detach")
    )
    later_clear = AsyncMock()
    monkeypatch.setattr(first, "clear_files_async", first_clear)
    monkeypatch.setattr(failing, "clear_files_async", failing_clear)
    monkeypatch.setattr(later, "clear_files_async", later_clear)
    monkeypatch.setattr(providers, "_providers", [first, failing, later])
    session = AsyncMock(spec=AsyncSession)
    media = [
        SimpleNamespace(id=10, provider_id=1),
        SimpleNamespace(id=11, provider_id=1),
        SimpleNamespace(id=20, provider_id=2),
        SimpleNamespace(id=30, provider_id=3),
    ]
    clear = DownloadBrowser._clear_provider_files_async  # pyright: ignore[reportPrivateUsage]
    result = await clear(session=session, media=media)  # type: ignore[arg-type]
    assert result.code() == ResultCode.BAD_REQUEST
    first_clear.assert_awaited_once_with(session=session, media_ids=[10, 11])
    failing_clear.assert_awaited_once_with(session=session, media_ids=[20])
    later_clear.assert_not_awaited()
    session.commit.assert_not_awaited()


@pytest.mark.parametrize("source", ["spotify", "spotifyScrapper", "youtube", "youtubeMusic"])
async def test_downloader_health_is_checked_without_an_active_youtube_provider(
    monkeypatch: pytest.MonkeyPatch, source: str
) -> None:
    from importlib import import_module

    from youtube.framework.potProvider import PotProvider

    module_names = {
        "spotify": "spotifyProvider",
        "spotifyScrapper": "spotifyScrapperProvider",
        "youtube": "yotubeProvider",
        "youtubeMusic": "youtubeMusicProvider",
    }
    module = import_module(f"{source}.framework.provider.{module_names[source]}")
    check = AsyncMock(
        return_value=Result(code=ResultCode.CONFIGURATION_ERROR, message="Missing runtime")
    )
    monkeypatch.setattr(PotProvider, "check_health_async", check)
    monkeypatch.setattr(providers, "_providers", [])
    health = await module.provider.check_health_async()
    assert health.code() == ResultCode.CONFIGURATION_ERROR
    assert health.message() == "Missing runtime"
    check.assert_awaited_once_with(max_age_seconds=30.0)


def test_collection_catalog_projections_compile_on_core_tables() -> None:
    """Collection browsing reads core tables, with one fixed set of columns each."""
    from core.access.collectionCatalog import collection_catalog

    expected = {
        "metadata": {"id", "name", "image_id"},
        "edges": {"parent_id", "media_id", "position", "added_at"},
        "details": {"id", "image_id", "release_date", "description", "owner_id", "owner"},
        "artists": {"parent_id", "artist_id", "position", "name", "image_id", "provider"},
    }
    for capability, columns in expected.items():
        projection = getattr(collection_catalog, capability)
        relation = projection(123) if capability == "edges" else projection()
        assert set(relation.c.keys()) == columns
        sql = str(select(relation).compile(dialect=postgresql.dialect()))
        assert "core." in sql


def test_collection_access_does_not_infer_provider_table_layouts() -> None:
    backend = Path(__file__).resolve().parents[2]
    paths = [
        backend / "core/access/collectionAccess.py",
        backend / "core/access/navigationPinAccess.py",
    ]
    for path in paths:
        tree = ast.parse(path.read_text())
        assert not any(
            isinstance(node, ast.Attribute) and node.attr == "schema" for node in ast.walk(tree)
        ), path
        assert "shared_metadata.tables.values()" not in path.read_text(), path
