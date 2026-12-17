"""Clients from before the sync engine hear of library and playlist changes from the log."""

from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.syncAccess import SyncAccess, SyncChangeRecord, SyncMediaRef
from core.framework.sync.legacyMessages import (
    BURST_LIMIT,
    LegacyMessage,
    LegacyMessages,
    fold_bursts,
)
from core.responses.mediaAddedToPlaylistMessage import MediaAddedToPlaylistMessage
from result import Result

PUBLIC_IDS = {1: "song-1", 2: "song-2", 10: "playlist-10"}
# Playlist 10: owner 7, contributor 8.
MEMBERS = {10: [7, 8]}


def _change(
    seq: int,
    table: str,
    op: str,
    row: dict[str, Any],
    old: dict[str, Any] | None = None,
) -> SyncChangeRecord:
    return SyncChangeRecord(seq=seq, table_name=table, op=op, row_data=row, old_data=old)


@pytest.fixture(autouse=True)
def _catalog(monkeypatch: pytest.MonkeyPatch) -> None:
    async def media_refs(
        session: AsyncSession, ids: list[int] | None = None, public_ids: list[str] | None = None
    ) -> Result[list[SyncMediaRef]]:
        known = [i for i in ids or [] if i in PUBLIC_IDS]
        return Result[list[SyncMediaRef]].ok(
            [SyncMediaRef(id=i, public_id=PUBLIC_IDS[i], media_type_key=1) for i in known]
        )

    async def members(
        session: AsyncSession, playlist_ids: list[int]
    ) -> Result[dict[int, list[int]]]:
        return Result[dict[int, list[int]]].ok(
            {i: MEMBERS[i] for i in playlist_ids if i in MEMBERS}
        )

    monkeypatch.setattr(SyncAccess, "media_refs_async", staticmethod(media_refs))
    monkeypatch.setattr(SyncAccess, "playlist_members_async", staticmethod(members))


async def _messages(*changes: SyncChangeRecord) -> list[tuple[int, dict[str, Any]]]:
    result = await LegacyMessages.from_changes_async(session=None, changes=changes)  # type: ignore[arg-type]
    assert result.is_ok()
    return [(m.user_id, m.message.model_dump()) for m in result.result()]


async def test_library_rows_become_added_and_removed_messages() -> None:
    assert await _messages(
        _change(1, "user_library_media", "I", {"user_id": 7, "media_id": 1}),
        _change(2, "user_library_media", "D", {"user_id": 7, "media_id": 2}),
    ) == [
        (7, {"type": "library_media_added", "publicId": "song-1"}),
        (7, {"type": "library_media_removed", "publicId": "song-2"}),
    ]


async def test_playlist_lifecycle_reaches_the_owner() -> None:
    row = {"id": 10, "owner_id": 7, "name": "Mix"}
    assert await _messages(
        _change(1, "playlist", "I", row),
        _change(2, "playlist", "D", row),
    ) == [
        (7, {"type": "playlist_created", "publicId": "playlist-10"}),
        (7, {"type": "playlist_deleted", "publicId": "playlist-10"}),
    ]


async def test_deleted_playlist_media_row_lends_its_public_id() -> None:
    # A delete removes the media row too, so its public id is only in the log.
    assert await _messages(
        _change(1, "playlist", "D", {"id": 99, "owner_id": 7, "name": "Gone"}),
        _change(2, "media", "D", {"id": 99, "public_id": "playlist-99"}),
    ) == [(7, {"type": "playlist_deleted", "publicId": "playlist-99"})]


async def test_rename_reaches_every_member_and_other_edits_say_nothing() -> None:
    old = {"id": 10, "owner_id": 7, "name": "Mix", "description": ""}
    renamed = {**old, "name": "Road trip"}
    described = {**old, "description": "Summer"}
    assert await _messages(
        _change(1, "playlist", "U", renamed, old),
        _change(2, "playlist", "U", described, old),
    ) == [
        (7, {"type": "playlist_renamed", "publicId": "playlist-10", "name": "Road trip"}),
        (8, {"type": "playlist_renamed", "publicId": "playlist-10", "name": "Road trip"}),
    ]


async def test_playlist_entries_reach_every_member() -> None:
    row = {"playlist_id": 10, "media_id": 1, "position": 3}
    added = {"publicId": "song-1", "playlistPublicId": "playlist-10"}
    assert await _messages(
        _change(1, "playlist_media", "I", row),
        _change(2, "playlist_media", "U", {**row, "position": 0}, row),
        _change(3, "playlist_media", "D", row),
    ) == [
        (7, {"type": "media_added_to_playlist", **added, "position": 3}),
        (8, {"type": "media_added_to_playlist", **added, "position": 3}),
        (7, {"type": "media_removed_from_playlist", **added}),
        (8, {"type": "media_removed_from_playlist", **added}),
    ]


async def test_other_tables_and_unknown_media_say_nothing() -> None:
    assert (
        await _messages(
            _change(1, "user_liked_media", "I", {"user_id": 7, "media_id": 1}),
            _change(2, "user_library_media", "I", {"user_id": 7, "media_id": 404}),
            _change(3, "media", "I", {"id": 5, "public_id": "new"}),
        )
        == []
    )


def test_large_bursts_fold_to_their_first_message() -> None:
    def entry(user_id: int, playlist_id: int) -> LegacyMessage:
        return LegacyMessage(
            user_id=user_id,
            message=MediaAddedToPlaylistMessage(
                publicId="song-1", playlistPublicId=f"playlist-{playlist_id}", position=0
            ),
            burst=("I", user_id, playlist_id),
        )

    album = [entry(7, 10) for _ in range(BURST_LIMIT + 1)]
    small = [entry(7, 11) for _ in range(BURST_LIMIT)]
    other_user = [entry(8, 10)]
    kept = fold_bursts([*album, *small, *other_user])
    assert kept == [album[0], *small, *other_user]
