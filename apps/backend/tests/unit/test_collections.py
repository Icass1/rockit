from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.bookmarkAccess import BookmarkAccess
from core.access.collectionAccess import CollectionAccess
from core.access.db.ormModels.image import ImageRow
from core.access.db.ormModels.storageObject import StorageObjectRow
from core.enums.playlistContributorRoleEnum import PlaylistContributorRoleEnum
from core.enums.queueTypeEnum import QueueTypeEnum
from core.framework.media.collection import Collection
from core.framework.models.collection import CollectionEntry, CollectionRecord
from core.framework.websocket.webSocketManager import ws_manager
from core.requests.collectionQueueRequest import CollectionQueueRequest
from core.responses.baseVideoResponse import BaseVideoResponse
from featured.controllers import featuredController
from result import Result, ResultCode

pytestmark = pytest.mark.unit


async def test_collection_summaries_load_shared_and_missing_images_in_one_query() -> None:
    cover = ImageRow(id=1, public_id="cover", storage_object_id=10)
    cover.storage_object = StorageObjectRow(id=10, bucket="covers", key="cover.png")
    avatar = ImageRow(id=2, public_id="avatar", storage_object_id=20)
    avatar.storage_object = StorageObjectRow(id=20, bucket="covers", key="avatar.png")
    rows = MagicMock()
    rows.all.return_value = [cover, avatar]
    session = AsyncMock(spec=AsyncSession)
    session.scalars.return_value = rows
    artist = dict(
        publicId="artist",
        name="Artist",
        url="",
        providerUrl="",
        dominantColor="",
        image_public_id="avatar",
    )
    albums = [
        CollectionRecord(
            i,
            f"album-{i}",
            1,
            2,
            f"Album {i}",
            dict(
                image_public_id="cover",
                artists=[artist],
                item_count=i,
            ),
        )
        for i in range(1, 31)
    ]
    playlist = CollectionRecord(
        31,
        "playlist",
        1,
        3,
        "Playlist",
        dict(image_public_id="missing", owner_info={**artist, "provider": "Core"}),
    )

    summaries = await Collection.summaries_async(session=session, records=[*albums, playlist])

    session.scalars.assert_awaited_once()
    arguments = session.scalars.await_args
    assert arguments is not None
    ids = next(iter(arguments.args[0].compile().params.values()))
    assert set(ids) == {"cover", "avatar", "missing"}
    assert [item.publicId for item in summaries] == [item.public_id for item in [*albums, playlist]]
    album, playlist_summary = summaries[0], summaries[-1]
    assert album.type == "album"
    assert album.imageUrl.endswith("/covers/cover.png")
    assert album.artists[0].imageUrl.endswith("/covers/avatar.png")
    assert album.songs == [] and album.total == 1
    assert playlist_summary.type == "playlist"
    assert playlist_summary.imageUrl == ""
    assert playlist_summary.owner.imageUrl.endswith("/covers/avatar.png")


@pytest.mark.parametrize("role", list(PlaylistContributorRoleEnum))
async def test_nested_playlist_preserves_contributor_roles(
    role: PlaylistContributorRoleEnum,
) -> None:
    """Nested playlists retain typed roles and serialize them as role names."""
    record = CollectionRecord(
        id=2,
        public_id="nested-list",
        provider_id=1,
        media_type_key=3,
        name="Nested playlist",
        data=dict(
            owner="Owner",
            item_count=5,
            contributors=[dict(userPublicId="user", username="Contributor", role=role)],
        ),
    )

    result = await Collection.hydrate_async(session=AsyncMock(spec=AsyncSession), records=[record])

    assert result.is_ok()
    playlist = result.result()[record.public_id]
    assert playlist.owner == "Owner"
    assert playlist.itemCount == 5
    assert playlist.medias == []
    assert playlist.contributors[0].role is role
    assert playlist.model_dump(mode="json")["contributors"] == [
        dict(userPublicId="user", username="Contributor", role=role.name)
    ]


async def test_access_failure_is_propagated_without_loading_items(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    failure: Result[list[CollectionRecord]] = Result(
        code=ResultCode.GENERAL_ERROR, message="Unavailable"
    )
    monkeypatch.setattr(CollectionAccess, "records_async", AsyncMock(return_value=failure))
    entries = AsyncMock()
    monkeypatch.setattr(CollectionAccess, "entries_async", entries)
    result = await Collection.page_async(
        session=AsyncMock(spec=AsyncSession), public_id="list", user_id=1
    )
    assert result.is_not_ok() and result.message() == "Unavailable"
    entries.assert_not_awaited()


async def test_empty_queue_does_not_replace_existing_queue(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    root = CollectionRecord(id=1, public_id="list", provider_id=1, media_type_key=3, name="List")
    monkeypatch.setattr(
        CollectionAccess,
        "records_async",
        AsyncMock(return_value=Result(code=ResultCode.OK, message="OK", result=[root])),
    )
    monkeypatch.setattr(
        CollectionAccess,
        "entries_async",
        AsyncMock(
            return_value=Result[tuple[list[CollectionEntry], int]](
                code=ResultCode.OK, message="OK", result=([], 0)
            )
        ),
    )
    monkeypatch.setattr(
        CollectionAccess,
        "public_ids_async",
        AsyncMock(return_value=Result[dict[int, str]](code=ResultCode.OK, message="OK", result={})),
    )
    save = AsyncMock()
    monkeypatch.setattr(CollectionAccess, "save_queue_async", save)
    result = await Collection.queue_async(
        session=AsyncMock(spec=AsyncSession), public_id="list", user_id=1
    )
    assert result.code() == ResultCode.BAD_REQUEST
    save.assert_not_awaited()


@pytest.mark.parametrize("bookmark_count", [0, 10])
@pytest.mark.parametrize("mixed_modes", [False, True])
@pytest.mark.parametrize("persist", [False, True])
@pytest.mark.parametrize("queue_type", list(QueueTypeEnum))
@pytest.mark.parametrize("start_public_id", [None, "track-0", "track-1"])
async def test_collection_queue_selects_and_persists_start_for_queue_mode(
    monkeypatch: pytest.MonkeyPatch,
    queue_type: QueueTypeEnum,
    start_public_id: str | None,
    bookmark_count: int,
    mixed_modes: bool,
    persist: bool,
) -> None:
    """Shuffle the initial selection unless a particular track was requested.

    The requested track plays whole; other tracks are split at NOTHING bookmarks.
    """
    root = CollectionRecord(id=1, public_id="list", provider_id=1, media_type_key=3, name="List")
    tracks = [
        CollectionRecord(
            id=i + 2, public_id=f"track-{i}", provider_id=1, media_type_key=5, name=f"Track {i}"
        )
        for i in range(3)
    ]
    monkeypatch.setattr(
        CollectionAccess,
        "records_async",
        AsyncMock(
            side_effect=[
                Result(code=ResultCode.OK, message="OK", result=[root]),
                Result(code=ResultCode.OK, message="OK", result=tracks),
            ]
        ),
    )
    entries = [
        CollectionEntry(
            parent_id=root.id, media_id=track.id, position=i, added_at=datetime.now(tz=UTC)
        )
        for i, track in enumerate(tracks)
    ]
    monkeypatch.setattr(
        CollectionAccess,
        "entries_async",
        AsyncMock(return_value=Result(code=ResultCode.OK, message="OK", result=(entries, 3))),
    )
    monkeypatch.setattr(
        CollectionAccess,
        "public_ids_async",
        AsyncMock(
            return_value=Result(
                code=ResultCode.OK,
                message="OK",
                result={track.id: track.public_id for track in tracks},
            )
        ),
    )
    monkeypatch.setattr(
        Collection,
        "hydrate_async",
        AsyncMock(
            return_value=Result(
                code=ResultCode.OK,
                message="OK",
                result={
                    track.public_id: BaseVideoResponse(
                        provider="test",
                        publicId=track.public_id,
                        providerUrl="",
                        name=track.name,
                        imageUrl="",
                        dominantColor="",
                        duration_ms=1000,
                        artists=[],
                        downloaded=False,
                    )
                    for track in tracks
                },
            )
        ),
    )

    timestamps = [0.05 + i * 0.09 for i in range(bookmark_count)]
    if bookmark_count:
        timestamps += [0.05, -1, float("inf"), 1e308, 1, 2]
    bookmarks = AsyncMock(
        return_value=Result[list[tuple[int, float, int]]].ok(
            [
                (tracks[0].id, timestamp, (i % 4) + 1 if mixed_modes else 1)
                for i, timestamp in enumerate(timestamps)
            ]
            + ([(tracks[1].id, 0.3, 2), (tracks[1].id, 0.6, 3)] if mixed_modes else [])
        )
    )
    monkeypatch.setattr(
        BookmarkAccess, "get_bookmark_timestamps_by_user_and_medias_async", bookmarks
    )

    monkeypatch.setattr(
        BookmarkAccess,
        "get_queue_bookmark_names_async",
        AsyncMock(
            return_value=Result[list[tuple[int, float, str | None]]].ok(
                [
                    (tracks[0].id, timestamp, f"Section {i}")
                    for i, timestamp in enumerate(timestamps)
                ]
            )
        ),
    )

    # Force a non-first track to lead the shuffle without relying on chance.
    def reverse_order(values: list[int]) -> None:
        values.reverse()

    monkeypatch.setattr("core.framework.media.collection.shuffle", reverse_order)
    session = AsyncMock(spec=AsyncSession)
    session.execute.return_value = MagicMock()
    session.execute.return_value.scalar_one.return_value = queue_type.value

    result = await Collection.queue_async(
        session=session,
        public_id="list",
        user_id=1,
        start_public_id=start_public_id,
        persist=persist,
    )

    assert result.is_ok(), result.info()
    response = result.result()
    split_first = bool(bookmark_count) and start_public_id != "track-0"
    if split_first:
        assert response.queue[0].bookmarkName == "Section 0"
        assert response.queue[1].bookmarkName == ("Section 4" if mixed_modes else "Section 1")
    first_count = (3 if mixed_modes else bookmark_count) if split_first else 1
    count = first_count + 2
    expected_type = queue_type if persist else QueueTypeEnum.SORTED
    expected_start = (
        {"track-0": 0, "track-1": first_count}[start_public_id]
        if start_public_id
        else (count - 1 if expected_type is QueueTypeEnum.RANDOM else 0)
    )
    assert response.queueType is expected_type
    assert response.currentQueueMediaId == expected_start
    selected = response.queue[expected_start]
    assert selected.media.publicId == (
        start_public_id
        if start_public_id
        else ("track-2" if expected_type is QueueTypeEnum.RANDOM else "track-0")
    )
    assert selected.sortedIndex == expected_start
    assert sorted(item.randomIndex for item in response.queue) == list(range(count))
    assert [item.sortedIndex for item in response.queue] == list(range(count))
    if split_first:
        assert [(item.startTimeMs, item.endTimeMs) for item in response.queue[:first_count]] == [
            (50 + i * 90, 50 + (i + 1) * 90 if i < 9 else None)
            for i in range(10)
            if not mixed_modes or i % 4 == 0
        ]
        assert {item.media.publicId for item in response.queue[:first_count]} == {"track-0"}
    else:
        assert all(item.startTimeMs is None and item.endTimeMs is None for item in response.queue)
    assert all(
        item.startTimeMs is None and item.endTimeMs is None for item in response.queue[first_count:]
    )
    bookmarks.assert_awaited_once()
    assert bookmarks.await_args is not None
    assert bookmarks.await_args.kwargs["user_id"] == 1
    assert set(bookmarks.await_args.kwargs["media_ids"]) == {2, 3, 4}
    assert response.total == count
    if not persist:
        session.commit.assert_not_awaited()
        return
    persisted_update = next(
        call.args[0]
        for call in session.execute.await_args_list
        if "current_queue_id" in call.args[0].compile().params
    )
    assert persisted_update.compile().params["current_queue_id"] == expected_start
    assert persisted_update.compile().params["current_time_ms"] == (selected.startTimeMs or 0)
    inserted_rows = session.execute.await_args_list[2].args[1]
    assert inserted_rows[expected_start]["random_index"] == selected.randomIndex
    assert [(row["start_time_ms"], row["end_time_ms"]) for row in inserted_rows] == [
        (item.startTimeMs, item.endTimeMs) for item in response.queue
    ]
    session.commit.assert_awaited_once()


@pytest.mark.parametrize(
    ("queue_type", "selected", "expected_start"),
    [
        (QueueTypeEnum.SORTED, None, 0),
        (QueueTypeEnum.RANDOM, None, 2),
        (QueueTypeEnum.RANDOM, "track-1", 1),
    ],
)
async def test_featured_queue_respects_shuffle_and_the_selected_song(
    monkeypatch: pytest.MonkeyPatch,
    queue_type: QueueTypeEnum,
    selected: str | None,
    expected_start: int,
) -> None:
    medias = [
        BaseVideoResponse(
            provider="test",
            publicId=f"track-{i}",
            providerUrl="",
            name=f"Track {i}",
            imageUrl="",
            dominantColor="",
            duration_ms=1000,
            artists=[],
            downloaded=True,
        )
        for i in range(3)
    ]
    playlist = SimpleNamespace(medias=[SimpleNamespace(item=media) for media in medias])
    media_rows = [SimpleNamespace(public_id=media.publicId, id=i) for i, media in enumerate(medias)]
    session = AsyncMock(spec=AsyncSession)
    monkeypatch.setattr(
        featuredController.AuthMiddleware,
        "get_current_user",
        MagicMock(return_value=Result[SimpleNamespace].ok(SimpleNamespace(id=1))),
    )
    monkeypatch.setattr(
        featuredController.DBSessionMiddleware, "get_session", MagicMock(return_value=session)
    )
    monkeypatch.setattr(
        featuredController.featured,
        "get_recent_mix_playlist_async",
        AsyncMock(return_value=Result[SimpleNamespace].ok(playlist)),
    )
    monkeypatch.setattr(
        featuredController.Media,
        "get_medias_from_public_ids_async",
        AsyncMock(return_value=Result[list[SimpleNamespace]].ok(media_rows)),
    )
    save = AsyncMock(return_value=Result[int].ok(queue_type.value))
    monkeypatch.setattr(CollectionAccess, "save_queue_async", save)

    def reverse_order(order: list[int]) -> None:
        order.reverse()

    monkeypatch.setattr("core.framework.media.collection.shuffle", reverse_order)
    send = AsyncMock()
    monkeypatch.setattr(ws_manager, "send_to_user_async", send)

    response = await featuredController.create_featured_queue(
        request=MagicMock(spec=Request),
        public_id="recent-mix",
        payload=CollectionQueueRequest(startPublicId=selected),
    )

    assert response.total == len(medias)
    assert response.queueType is queue_type
    assert response.currentQueueMediaId == expected_start
    assert [item.sortedIndex for item in response.queue] == [0, 1, 2]
    expected_order = [2, 1, 0] if selected is None else [1, 2, 0]
    shuffled = sorted(response.queue, key=lambda item: item.randomIndex)
    assert [item.queueMediaId for item in shuffled] == expected_order
    assert save.await_args is not None
    saved = save.await_args.kwargs
    assert saved["start_by_queue_type"][queue_type.value] == expected_start
    assert [item.random_index for item in saved["queue_items"]] == [
        item.randomIndex for item in response.queue
    ]
    send.assert_awaited_once()
