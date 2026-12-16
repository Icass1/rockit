"""Playlist and library mutations of slice S1 against real PostgreSQL."""

from collections.abc import Mapping
from datetime import UTC, datetime

from sqlalchemy import insert, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from core.access.corePlaylistAccess import CorePlaylistAccess, NewCorePlaylistEntry
from core.access.db.shared_metadata import shared_metadata
from core.access.syncAccess import SyncAccess, SyncChangeRecord
from core.access.syncSchemaAccess import SyncSchemaAccess
from core.framework.sync.features.media.mediaImpact import SyncImpactResolver
from core.framework.sync.features.media.mediaSource import MediaSyncSource
from core.framework.sync.syncMutations import SyncMutations
from core.framework.sync.syncRegistry import SyncRegistry
from core.framework.sync.syncSource import SyncContext

OWNER_ID = 1
OTHER_ID = 2
_NOW = datetime(2026, 1, 1, tzinfo=UTC)


async def _install(session: AsyncSession) -> None:
    engine = session.bind
    assert isinstance(engine, AsyncEngine)
    installed = await SyncSchemaAccess.install_async(
        engine=engine, watched_tables=SyncRegistry.watched_tables()
    )
    assert installed.is_ok(), installed.info()


async def _playlist(session: AsyncSession, name: str = "Road trip") -> int:
    created = await CorePlaylistAccess.create_playlist_async(
        session=session,
        provider_id=2,
        provider_url="",
        name=name,
        description=None,
        image_id=None,
        owner_id=OWNER_ID,
        owner_name="user-1",
        is_public=True,
    )
    assert created.is_ok(), created.info()
    await session.commit()
    return created.result().id


async def _changes(session: AsyncSession, after: int) -> list[SyncChangeRecord]:
    changes = await SyncAccess.changes_since_async(session=session, after_seq=after, limit=1000)
    assert changes.is_ok(), changes.info()
    return changes.result()


async def _max_seq(session: AsyncSession) -> int:
    bounds = await SyncAccess.log_bounds_async(session=session)
    assert bounds.is_ok(), bounds.info()
    return bounds.result()[1]


async def _public_id(session: AsyncSession, media_id: int) -> str:
    return (
        await session.execute(
            text("SELECT public_id FROM core.media WHERE id = :id"), {"id": media_id}
        )
    ).scalar_one()


async def _entries(session: AsyncSession, playlist_id: int) -> list[int]:
    rows = await session.execute(
        text(
            "SELECT media_id FROM core.playlist_media WHERE playlist_id = :id "
            "ORDER BY position, media_id"
        ),
        {"id": playlist_id},
    )
    return [row[0] for row in rows]


async def _visible_entries(session: AsyncSession, user_id: int, playlist_id: int) -> list[int]:
    edges = await SyncAccess.edges_async(session=session, user_id=user_id, parent_ids=[playlist_id])
    assert edges.is_ok(), edges.info()
    return [edge.child.id for edge in edges.result()]


class _Runner:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.count = 0

    async def __call__(self, user_id: int, name: str, args: Mapping[str, object]) -> str | None:
        """Run one mutation under a fresh id; None when accepted, else the rejection."""
        self.count += 1
        result = await SyncMutations.run_async(
            session=self.session,
            user_id=user_id,
            mutation_id=f"m{self.count}",
            name=name,
            args=dict(args),
        )
        if result.is_ok():
            await self.session.commit()
            return None
        await self.session.rollback()
        return result.message()


async def _playlist_with_entries(session: AsyncSession, count: int) -> tuple[int, list[int]]:
    """A playlist owned by OWNER_ID holding ``count`` other playlists as entries."""
    playlist_id = await _playlist(session, name="Mix")
    children = [await _playlist(session, name=f"Child {i}") for i in range(count)]
    added = await CorePlaylistAccess.append_playlist_media_async(
        session=session,
        playlist_id=playlist_id,
        entries=[NewCorePlaylistEntry(media_id=child, added_at=_NOW) for child in children],
    )
    assert added.is_ok(), added.info()
    await session.commit()
    return playlist_id, children


async def test_reorder_moves_an_entry_before_another(database: AsyncSession) -> None:
    await _install(database)
    run = _Runner(database)
    playlist_id, (a, b, c) = await _playlist_with_entries(database, 3)
    playlist = await _public_id(database, playlist_id)
    ids = {media_id: await _public_id(database, media_id) for media_id in (a, b, c, playlist_id)}

    def reorder(media: int, before: int | None) -> dict[str, object]:
        return {
            "playlistPublicId": playlist,
            "mediaPublicId": ids[media],
            "beforeMediaPublicId": None if before is None else ids[before],
        }

    start = await _max_seq(database)
    assert await run(OWNER_ID, "playlist.reorder", reorder(c, a)) is None
    assert await _entries(database, playlist_id) == [c, a, b]
    # Moving the last entry first renumbers every entry it passes, and no other.
    moved = await _changes(database, after=start)
    assert len(moved) == 3

    assert await run(OWNER_ID, "playlist.reorder", reorder(c, None)) is None
    assert await _entries(database, playlist_id) == [a, b, c]
    assert await run(OWNER_ID, "playlist.reorder", reorder(a, c)) is None
    assert await _entries(database, playlist_id) == [b, a, c]

    # Before itself, or a media no longer in the playlist: accepted, nothing moves.
    before = await _max_seq(database)
    assert await run(OWNER_ID, "playlist.reorder", reorder(a, a)) is None
    assert await run(OWNER_ID, "playlist.reorder", reorder(playlist_id, a)) is None
    assert await _max_seq(database) == before

    assert await run(OTHER_ID, "playlist.reorder", reorder(a, None)) == "SYNC_PLAYLIST_FORBIDDEN"
    assert (
        await run(OWNER_ID, "playlist.reorder", {**reorder(a, None), "playlistPublicId": "nope"})
        == "SYNC_PLAYLIST_NOT_FOUND"
    )


async def test_set_disabled_hides_entries_for_that_user_only(database: AsyncSession) -> None:
    await _install(database)
    run = _Runner(database)
    playlist_id, (a, b) = await _playlist_with_entries(database, 2)
    flag = {
        "playlistPublicId": await _public_id(database, playlist_id),
        "mediaPublicId": await _public_id(database, b),
    }

    # Any user who can open the playlist keeps their own flag.
    assert await run(OTHER_ID, "playlist.setDisabled", {**flag, "disabled": True}) is None
    assert await run(OTHER_ID, "playlist.setDisabled", {**flag, "disabled": True}) is None
    assert await _visible_entries(database, OTHER_ID, playlist_id) == [a]
    assert await _visible_entries(database, OWNER_ID, playlist_id) == [a, b]

    assert await run(OTHER_ID, "playlist.setDisabled", {**flag, "disabled": False}) is None
    assert await _visible_entries(database, OTHER_ID, playlist_id) == [a, b]
    assert (
        await run(
            OTHER_ID,
            "playlist.setDisabled",
            {**flag, "playlistPublicId": "nope", "disabled": True},
        )
        == "SYNC_PLAYLIST_NOT_FOUND"
    )


async def test_contributors_are_managed_by_the_owner(database: AsyncSession) -> None:
    await _install(database)
    run = _Runner(database)
    playlist = await _public_id(database, await _playlist(database))
    rename = {"publicId": playlist, "name": "Ours"}
    editor = {"playlistPublicId": playlist, "userPublicId": "user-2", "role": "EDITOR"}

    assert await run(OTHER_ID, "playlist.rename", rename) == "SYNC_PLAYLIST_FORBIDDEN"
    assert await run(OWNER_ID, "playlist.addContributor", editor) is None
    assert await run(OTHER_ID, "playlist.rename", rename) is None
    # An editor may edit entries but not manage people.
    assert await run(OTHER_ID, "playlist.addContributor", editor) == "SYNC_PLAYLIST_OWNER_ONLY"

    # A contributor already there gets the new role.
    assert await run(OWNER_ID, "playlist.addContributor", {**editor, "role": "VIEWER"}) is None
    assert await run(OTHER_ID, "playlist.rename", rename) == "SYNC_PLAYLIST_FORBIDDEN"

    assert await run(OWNER_ID, "playlist.addContributor", {**editor, "role": "OWNER"}) == (
        "SYNC_INVALID_ARGUMENTS"
    )
    assert await run(OWNER_ID, "playlist.addContributor", {**editor, "userPublicId": "user-1"}) == (
        "SYNC_PLAYLIST_OWNER_ROLE"
    )
    assert await run(OWNER_ID, "playlist.addContributor", {**editor, "userPublicId": "nobody"}) == (
        "SYNC_USER_NOT_FOUND"
    )

    remove = {"playlistPublicId": playlist, "userPublicId": "user-2"}
    assert await run(OTHER_ID, "playlist.removeContributor", remove) == "SYNC_PLAYLIST_FORBIDDEN"
    assert await run(OWNER_ID, "playlist.removeContributor", remove) is None
    assert await run(OWNER_ID, "playlist.removeContributor", remove) is None
    assert await run(
        OWNER_ID, "playlist.removeContributor", {**remove, "userPublicId": "user-1"}
    ) == ("SYNC_PLAYLIST_OWNER_ROLE")
    roles = await database.execute(
        text("SELECT user_id FROM core.playlist_contributor WHERE user_id = :id"),
        {"id": OTHER_ID},
    )
    assert roles.all() == []


async def test_delete_removes_the_playlist_everywhere(database: AsyncSession) -> None:
    await _install(database)
    run = _Runner(database)
    playlist_id = await _playlist(database)
    playlist = await _public_id(database, playlist_id)
    holder_id = await _playlist(database, name="Holds the deleted one")
    added = await CorePlaylistAccess.append_playlist_media_async(
        session=database,
        playlist_id=holder_id,
        entries=[NewCorePlaylistEntry(media_id=playlist_id, added_at=_NOW)],
    )
    assert added.is_ok(), added.info()
    await database.execute(
        insert(shared_metadata.tables["core.user_library_media"]),
        [dict(user_id=user_id, media_id=playlist_id) for user_id in (OWNER_ID, OTHER_ID)],
    )
    await database.commit()

    assert await run(OTHER_ID, "playlist.delete", {"publicId": playlist}) == (
        "SYNC_PLAYLIST_FORBIDDEN"
    )
    start = await _max_seq(database)
    assert await run(OWNER_ID, "playlist.delete", {"publicId": playlist}) is None
    # Deleting it again, as a resend from another device would, is accepted.
    assert await run(OWNER_ID, "playlist.delete", {"publicId": playlist}) is None

    left = await database.execute(
        text(
            "SELECT (SELECT count(*) FROM core.playlist WHERE id = :id), "
            "(SELECT count(*) FROM core.user_library_media WHERE media_id = :id), "
            "(SELECT count(*) FROM core.playlist_media WHERE media_id = :id)"
        ),
        {"id": playlist_id},
    )
    assert tuple(left.one()) == (0, 0, 0)

    # Each user's client is told to drop the library row and the collection.
    changes = await _changes(database, after=start)
    for user_id in (OWNER_ID, OTHER_ID):
        ops = await MediaSyncSource().changes_async(
            session=database, context=SyncContext(user_id=user_id), changes=changes
        )
        assert ops.is_ok(), ops.info()
        deletes = {(op.table, op.key) for op in ops.result() if op.value is None}
        assert {("library", playlist), ("collections", playlist)} <= deletes


async def test_library_add_and_remove(database: AsyncSession) -> None:
    await _install(database)
    run = _Runner(database)
    playlist_id = await _playlist(database)
    media = {"mediaPublicId": await _public_id(database, playlist_id)}

    async def in_library() -> bool:
        found = await SyncAccess.library_entries_async(
            session=database, user_id=OTHER_ID, media_ids=[playlist_id]
        )
        assert found.is_ok(), found.info()
        return playlist_id in found.result()

    start = await _max_seq(database)
    assert await run(OTHER_ID, "library.add", media) is None
    assert await run(OTHER_ID, "library.add", media) is None
    assert await in_library()
    impact = await SyncImpactResolver.resolve_async(
        session=database, user_id=OTHER_ID, changes=await _changes(database, after=start)
    )
    assert impact.is_ok(), impact.info()
    assert impact.result().library == {playlist_id}

    assert await run(OTHER_ID, "library.remove", media) is None
    assert await run(OTHER_ID, "library.remove", media) is None
    assert not await in_library()
    assert await run(OTHER_ID, "library.add", {"mediaPublicId": "nope"}) == ("SYNC_MEDIA_NOT_FOUND")
    assert await run(OTHER_ID, "library.remove", {"mediaPublicId": "nope"}) is None
