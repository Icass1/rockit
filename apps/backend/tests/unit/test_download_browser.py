from dataclasses import dataclass
from datetime import UTC, datetime
from types import SimpleNamespace
from typing import TypeVar
from unittest.mock import AsyncMock, Mock

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.downloadAccess import DownloadAccess
from core.access.downloadBrowseAccess import DownloadBrowseAccess
from core.enums.downloadStatusEnum import DownloadStatusEnum
from core.framework import providers
from core.framework.downloader import downloads_manager
from core.framework.downloader.deferredDownload import DeferredDownload
from core.framework.downloader.downloadBrowser import DownloadBrowser
from core.framework.downloader.downloader import Downloader
from core.framework.media.image import Image
from core.framework.objectFiles import ObjectFiles
from core.framework.user.user import User
from result import Result, ResultCode
from tests.fake_object_store import FakeObjectStore

T = TypeVar("T")

pytestmark = pytest.mark.unit


def ok[T](value: T) -> Result[T]:
    return Result(code=ResultCode.OK, message="OK", result=value)


async def test_browse_limits_headers_and_previews_before_loading_metadata(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        Image,
        "get_internal_image_url_by_public_id_async",
        AsyncMock(return_value="https://s3.example.test/cover"),
    )
    now = datetime.now(UTC)
    rows = [
        dict(
            id=i,
            public_id=f"group-{i}",
            title="Imported playlist",
            name="Spotify playlist",
            date_started=now,
            date_ended=now,
            source_public_id="playlist",
            total=1000,
            completed=1000,
            failed=0,
            active=0,
            matching=1000,
            manageable=True,
            provider_url="https://open.spotify.com/playlist/spotify-playlist",
            media_type_key=3,
            provider_id=2,
            image_public_id="cover",
            provider="Spotify",
            in_library=False,
        )
        for i in range(13)
    ]
    monkeypatch.setattr(DownloadBrowseAccess, "groups_async", AsyncMock(return_value=ok(rows)))
    monkeypatch.setattr(
        DownloadBrowseAccess,
        "totals_async",
        AsyncMock(return_value=ok(dict(total=13000, active=0, completed=13000, failed=0))),
    )
    previews = AsyncMock(return_value=ok([]))
    monkeypatch.setattr(DownloadBrowseAccess, "items_async", previews)
    result = await DownloadBrowser.page_async(
        session=AsyncMock(spec=AsyncSession),
        user_id=1,
        page=0,
        status="all",
        kind="playlist",
        query="",
    )
    assert result.is_ok()
    page = result.result()
    assert len(page.groups) == 12 and page.hasMore
    assert page.totals.total == 13000
    assert previews.call_args.kwargs["group_ids"] == list(range(12))
    assert previews.call_args.kwargs["limit"] == 6
    group = page.groups[0]
    assert group.name == "Spotify playlist"
    assert group.sourceType == "playlist" and group.sourceUrl == "/playlist/playlist"
    assert group.providerUrl == "https://open.spotify.com/playlist/spotify-playlist"
    assert group.imageUrl is not None
    assert group.imageUrl == "https://s3.example.test/cover"
    assert group.total == 1000 and group.hasMoreItems and group.canManage


async def test_group_item_page_checks_ownership_before_loading_tracks(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        DownloadAccess,
        "get_download_group_by_public_id",
        AsyncMock(return_value=Result(code=ResultCode.NOT_FOUND, message="Not found")),
    )
    tracks = AsyncMock()
    monkeypatch.setattr(DownloadBrowseAccess, "items_async", tracks)
    result = await DownloadBrowser.items_async(
        session=AsyncMock(spec=AsyncSession),
        user_id=2,
        public_id="another-users-group",
        offset=0,
        status="all",
    )
    assert result.code() == ResultCode.NOT_FOUND
    tracks.assert_not_awaited()


@dataclass
class GroupActionFixture:
    group: SimpleNamespace
    row: SimpleNamespace
    media: SimpleNamespace
    clear: AsyncMock
    reset: AsyncMock
    hide: AsyncMock
    queue: Mock
    store: FakeObjectStore
    provider_clear: AsyncMock


@pytest.fixture
def group_action(
    monkeypatch: pytest.MonkeyPatch, object_store: FakeObjectStore
) -> GroupActionFixture:
    group = SimpleNamespace(id=10, seen=False)
    row = SimpleNamespace(id=12, status_key=3)
    media = SimpleNamespace(id=20, public_id="song", provider_id=2)
    monkeypatch.setattr(
        DownloadAccess,
        "get_download_group_by_public_id",
        AsyncMock(return_value=ok(group)),
    )
    monkeypatch.setattr(
        DownloadBrowseAccess,
        "group_rows_async",
        AsyncMock(return_value=ok([(row, media)])),
    )
    provider = Mock()
    provider.can_manage_downloads.return_value = True
    provider.clear_files_async = AsyncMock(
        return_value=Result(code=ResultCode.OK, message="OK", result=True)
    )
    monkeypatch.setattr(providers, "find_media_provider", Mock(return_value=provider))
    monkeypatch.setattr(
        DownloadBrowseAccess,
        "has_other_active_async",
        AsyncMock(return_value=ok(False)),
    )
    clear = AsyncMock(return_value=ok(["song.mp3"]))
    reset = AsyncMock(return_value=ok(True))
    hide = AsyncMock(return_value=ok(True))
    queue = Mock()
    monkeypatch.setattr(DownloadBrowseAccess, "clear_files_async", clear)
    monkeypatch.setattr(DownloadBrowseAccess, "reset_group_async", reset)
    monkeypatch.setattr(DownloadAccess, "mark_download_group_seen", hide)
    monkeypatch.setattr(downloads_manager, "add_download", queue)
    object_store.objects["song.mp3"] = b"audio"
    return GroupActionFixture(
        group=group,
        row=row,
        media=media,
        clear=clear,
        reset=reset,
        hide=hide,
        queue=queue,
        store=object_store,
        provider_clear=provider.clear_files_async,
    )


@pytest.mark.parametrize("action", ["delete", "retry"])
async def test_group_actions_are_atomic_batches_and_preserve_source_context(
    group_action: GroupActionFixture, action: str
) -> None:
    session = AsyncMock(spec=AsyncSession)
    fixture = group_action
    result = await DownloadBrowser.group_action_async(
        session=session, user_id=1, public_id="playlist-group", action=action
    )
    assert result.is_ok()
    session.commit.assert_awaited_once()
    if action == "delete":
        fixture.clear.assert_awaited_once_with(session=session, media_ids=[20])
        fixture.provider_clear.assert_awaited_once_with(session=session, media_ids=[20])
        assert "song.mp3" not in fixture.store.objects
        assert list(fixture.store.objects.values()) == [b"audio"]
        fixture.hide.assert_awaited_once_with(session=session, group=fixture.group)
        fixture.queue.assert_not_called()
    else:
        fixture.clear.assert_not_awaited()
        fixture.provider_clear.assert_not_awaited()
        assert fixture.store.objects == {"song.mp3": b"audio"}
        fixture.reset.assert_awaited_once_with(
            session=session, group=fixture.group, download_ids=[12]
        )
        queued = fixture.queue.call_args.args[0]
        assert isinstance(queued, DeferredDownload)
        assert queued.public_id == "song" and queued.download_group_id == 10
        assert queued.provider_id == 2 and queued.user_id == 1
        assert queued.replace_existing is True


@pytest.mark.parametrize("status", [1, 2, 5, 6, 7])
async def test_active_group_actions_do_not_touch_files_or_queue(
    group_action: GroupActionFixture, status: int
) -> None:
    group_action.row.status_key = status
    result = await DownloadBrowser.group_action_async(
        session=AsyncMock(spec=AsyncSession),
        user_id=1,
        public_id="group",
        action="delete",
    )
    assert result.code() == ResultCode.BAD_REQUEST
    group_action.clear.assert_not_awaited()
    group_action.queue.assert_not_called()


@pytest.mark.parametrize("status", [1, 2, 5, 6, 7])
async def test_cancel_and_delete_a_stale_group_preserves_audio(
    group_action: GroupActionFixture, monkeypatch: pytest.MonkeyPatch, status: int
) -> None:
    session = AsyncMock(spec=AsyncSession)
    group_action.row.status_key = status

    def assert_committed(*, download_ids: set[int]) -> None:
        assert download_ids == {12}
        session.commit.assert_awaited_once()

    stop_workers = Mock(side_effect=assert_committed)
    monkeypatch.setattr(downloads_manager, "cancel_downloads", stop_workers)
    update_group = AsyncMock(return_value=ok(group_action.group))
    monkeypatch.setattr(DownloadAccess, "update_download_group_completion", update_group)
    unavailable_provider = Mock(return_value=None)
    monkeypatch.setattr(providers, "find_media_provider", unavailable_provider)

    cancelled = await DownloadBrowser.group_action_async(
        session=session, user_id=1, public_id="group", action="cancel"
    )
    assert cancelled.is_ok()
    assert group_action.row.status_key == DownloadStatusEnum.CANCELLED.value
    assert isinstance(group_action.row.date_ended, datetime)
    stop_workers.assert_called_once_with(download_ids={12})
    update_group.assert_awaited_once_with(session=session, download_group_id=10)

    deleted = await DownloadBrowser.group_action_async(
        session=session, user_id=1, public_id="group", action="delete"
    )
    assert deleted.is_ok()
    unavailable_provider.assert_not_called()
    group_action.clear.assert_not_awaited()
    group_action.hide.assert_awaited_once_with(session=session, group=group_action.group)
    assert group_action.store.objects == {"song.mp3": b"audio"}


async def test_cancel_item_checks_ownership_and_is_repeatable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    session = AsyncMock(spec=AsyncSession)
    download = SimpleNamespace(id=2, download_group_id=3, status_key=1)
    find = AsyncMock(
        side_effect=[
            Result(code=ResultCode.NOT_FOUND, message="Not found"),
            ok(download),
            ok(download),
        ]
    )
    monkeypatch.setattr(DownloadAccess, "owned_download_for_cancellation_async", find)
    monkeypatch.setattr(
        DownloadAccess, "update_download_group_completion", AsyncMock(return_value=ok(True))
    )
    stop_workers = Mock()
    monkeypatch.setattr(downloads_manager, "cancel_downloads", stop_workers)

    forbidden = await Downloader.cancel_download_async(
        session=session, user_id=2, public_id="download"
    )
    assert forbidden.code() == ResultCode.NOT_FOUND
    find.assert_awaited_once_with(session=session, public_id="download", user_id=2)
    session.commit.assert_not_awaited()

    for _ in range(2):
        cancelled = await Downloader.cancel_download_async(
            session=session, user_id=1, public_id="download"
        )
        assert cancelled.is_ok()
    assert download.status_key == DownloadStatusEnum.CANCELLED.value
    session.commit.assert_awaited_once()
    stop_workers.assert_called_once_with(download_ids={2})


async def test_another_active_group_prevents_file_changes(
    group_action: GroupActionFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(
        DownloadBrowseAccess, "has_other_active_async", AsyncMock(return_value=ok(True))
    )
    result = await DownloadBrowser.group_action_async(
        session=AsyncMock(spec=AsyncSession),
        user_id=1,
        public_id="group",
        action="retry",
    )
    assert result.code() == ResultCode.BAD_REQUEST
    group_action.clear.assert_not_awaited()


async def test_failed_group_commit_restores_files_and_does_not_queue(
    group_action: GroupActionFixture,
) -> None:
    session = AsyncMock(spec=AsyncSession)
    session.commit.side_effect = RuntimeError("Database unavailable")
    result = await DownloadBrowser.group_action_async(
        session=session, user_id=1, public_id="group", action="retry"
    )
    assert result.is_not_ok()
    session.rollback.assert_awaited_once()
    assert group_action.store.objects["song.mp3"] == b"audio"
    group_action.queue.assert_not_called()


async def test_deferred_download_prepares_only_inside_worker(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from core.access.downloadReuseAccess import DownloadReuseAccess
    from core.framework.models.downloadCandidate import DownloadCandidate
    from core.utils.downloadFiles import DownloadFiles

    monkeypatch.setattr(
        DownloadReuseAccess,
        "candidates_async",
        AsyncMock(
            side_effect=[
                ok([DownloadCandidate(id=1, public_id="song", provider_id=4, path=None)]),
                ok([DownloadCandidate(id=1, public_id="song", provider_id=4, path="song.mp3")]),
            ]
        ),
    )
    monkeypatch.setattr(DownloadFiles, "existing_ids_async", AsyncMock(return_value=set()))
    monkeypatch.setattr(ObjectFiles, "exists_async", AsyncMock(return_value=True))
    provider = Mock()
    task = SimpleNamespace(
        title="Song title",
        artist="Artist",
        provider_id=0,
        retry_count=0,
        download_method_async=AsyncMock(return_value=ResultCode(code=ResultCode.OK, message="OK")),
    )
    provider.start_download_async = AsyncMock(return_value=ok(task))
    monkeypatch.setattr(providers, "find_media_provider", Mock(return_value=provider))
    deferred = DeferredDownload(public_id="song", download_id=1, download_group_id=2, user_id=3)
    deferred.provider_id = 4
    provider.start_download_async.assert_not_awaited()
    result = await deferred.download_method_async(session=AsyncMock(spec=AsyncSession))
    assert result.is_ok()
    assert deferred.title == "Song title" and deferred.artist == "Artist"
    assert task.provider_id == 4
    task.download_method_async.assert_awaited_once()


async def test_track_pages_propagate_song_search_and_report_the_real_total(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        DownloadAccess,
        "get_download_group_by_public_id",
        AsyncMock(return_value=ok(SimpleNamespace(id=3, seen=False))),
    )
    load = AsyncMock(return_value=ok([]))
    count = AsyncMock(return_value=ok(125))
    monkeypatch.setattr(DownloadBrowseAccess, "items_async", load)
    monkeypatch.setattr(DownloadBrowseAccess, "item_count_async", count)
    result = await DownloadBrowser.items_async(
        session=AsyncMock(spec=AsyncSession),
        user_id=1,
        public_id="group",
        offset=48,
        status="completed",
        query="A song",
    )
    assert result.is_ok() and result.result().total == 125
    assert load.call_args.kwargs["query"] == "A song"
    assert load.call_args.kwargs["limit"] == 49
    assert count.call_args.kwargs["query"] == "A song"


@pytest.mark.parametrize("source_public_id", ["playlist-source", "album-source", None])
async def test_library_group_saves_source_or_all_legacy_tracks_without_changing_files(
    group_action: GroupActionFixture,
    monkeypatch: pytest.MonkeyPatch,
    source_public_id: str | None,
) -> None:
    group_action.group.source_public_id = source_public_id
    group_action.row.status_key = 1
    second = SimpleNamespace(id=21, public_id="song-two", provider_id=2)
    monkeypatch.setattr(
        DownloadBrowseAccess,
        "group_rows_async",
        AsyncMock(
            return_value=ok(
                [
                    (group_action.row, group_action.media),
                    (group_action.row, second),
                    (group_action.row, group_action.media),
                ]
            )
        ),
    )
    save = AsyncMock(return_value=ok(True))
    monkeypatch.setattr(User, "add_medias_to_library_async", save)
    session = AsyncMock(spec=AsyncSession)
    result = await DownloadBrowser.group_action_async(
        session=session, user_id=1, public_id="group", action="library"
    )
    assert result.is_ok()
    save.assert_awaited_once_with(
        session=session,
        user_id=1,
        public_ids=[source_public_id] if source_public_id else ["song", "song-two"],
    )
    group_action.clear.assert_not_awaited()
    group_action.queue.assert_not_called()
    assert group_action.store.objects["song.mp3"] == b"audio"


async def test_library_group_rejects_hidden_group_and_propagates_save_failure(
    group_action: GroupActionFixture,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    group_action.group.source_public_id = None
    save = AsyncMock(return_value=Result(code=ResultCode.GENERAL_ERROR, message="Save failed"))
    monkeypatch.setattr(User, "add_medias_to_library_async", save)
    group_action.group.seen = True
    session = AsyncMock(spec=AsyncSession)
    result = await DownloadBrowser.group_action_async(
        session=session, user_id=1, public_id="group", action="library"
    )
    assert result.code() == ResultCode.NOT_FOUND
    save.assert_not_awaited()
    group_action.group.seen = False
    result = await DownloadBrowser.group_action_async(
        session=session, user_id=1, public_id="group", action="library"
    )
    assert result.code() == ResultCode.GENERAL_ERROR
    assert result.message() == "Save failed"


async def test_group_action_rejects_provider_without_download_management(
    group_action: GroupActionFixture, monkeypatch: pytest.MonkeyPatch
) -> None:
    provider = Mock()
    provider.can_manage_downloads.return_value = False
    monkeypatch.setattr(providers, "find_media_provider", Mock(return_value=provider))
    result = await DownloadBrowser.group_action_async(
        session=AsyncMock(spec=AsyncSession),
        user_id=1,
        public_id="group",
        action="retry",
    )
    assert result.code() == ResultCode.BAD_REQUEST
    group_action.clear.assert_not_awaited()
    group_action.queue.assert_not_called()
