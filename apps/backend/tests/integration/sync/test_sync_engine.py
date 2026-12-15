"""The sync change log, mutations and impact resolution against real PostgreSQL."""

from collections.abc import Mapping
from types import SimpleNamespace

import pytest
from sqlalchemy import insert, text, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from core.access.corePlaylistAccess import CorePlaylistAccess
from core.access.db.shared_metadata import shared_metadata
from core.access.syncAccess import SyncAccess, SyncChangeRecord
from core.access.syncSchemaAccess import SyncSchemaAccess
from core.framework.media.image import Image
from core.framework.sync.features.media.mediaImpact import SyncImpactResolver
from core.framework.sync.syncMutations import SyncMutations
from core.framework.sync.syncRegistry import SyncRegistry
from result import Result

OWNER_ID = 1
OTHER_ID = 2


def _engine(session: AsyncSession) -> AsyncEngine:
    bind = session.bind
    assert isinstance(bind, AsyncEngine)
    return bind


async def _install(session: AsyncSession) -> None:
    installed = await SyncSchemaAccess.install_async(
        engine=_engine(session), watched_tables=SyncRegistry.watched_tables()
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


async def _changes(session: AsyncSession, after: int = 0) -> list[SyncChangeRecord]:
    changes = await SyncAccess.changes_since_async(session=session, after_seq=after, limit=1000)
    assert changes.is_ok(), changes.info()
    return changes.result()


async def _max_seq(session: AsyncSession) -> int:
    bounds = await SyncAccess.log_bounds_async(session=session)
    assert bounds.is_ok(), bounds.info()
    return bounds.result()[1]


async def test_install_is_idempotent_and_skips_no_op_updates(database: AsyncSession) -> None:
    await _install(database)
    await _install(database)
    playlist_id = await _playlist(database)
    playlists = shared_metadata.tables["core.playlist"]

    before = await _max_seq(database)
    await database.execute(
        update(playlists).where(playlists.c.id == playlist_id).values(name="Road trip")
    )
    await database.commit()
    assert await _max_seq(database) == before

    await database.execute(
        update(playlists).where(playlists.c.id == playlist_id).values(name="Summer")
    )
    await database.commit()
    renamed = await _changes(database, after=before)
    assert [(c.table_name, c.op, c.row_data["name"]) for c in renamed] == [
        ("playlist", "U", "Summer")
    ]
    assert renamed[0].old_data is not None and renamed[0].old_data["name"] == "Road trip"


async def test_sequence_follows_commit_order(database: AsyncSession) -> None:
    """A transaction that writes first but commits last must not be skipped by a cursor."""
    await _install(database)
    slow_id = await _playlist(database, name="Slow")
    fast_id = await _playlist(database, name="Fast")
    playlists = shared_metadata.tables["core.playlist"]
    start = await _max_seq(database)

    async with AsyncSession(_engine(database)) as slow, AsyncSession(_engine(database)) as fast:
        await slow.execute(update(playlists).where(playlists.c.id == slow_id).values(name="Slow 2"))
        await fast.execute(update(playlists).where(playlists.c.id == fast_id).values(name="Fast 2"))
        await fast.commit()
        # A client reading now sees the fast change; the slow one must come after it.
        seen = await _changes(database, after=start)
        assert [c.row_data["name"] for c in seen] == ["Fast 2"]
        cursor = seen[-1].seq
        await slow.commit()

    later = await _changes(database, after=cursor)
    assert [c.row_data["name"] for c in later] == ["Slow 2"]
    pending = await database.execute(text("SELECT count(*) FROM sync.change WHERE seq IS NULL"))
    assert pending.scalar() == 0


async def test_rename_mutation_runs_once_and_checks_access(database: AsyncSession) -> None:
    await _install(database)
    playlist_id = await _playlist(database)
    public_id = (
        await database.execute(
            text("SELECT public_id FROM core.media WHERE id = :id"), {"id": playlist_id}
        )
    ).scalar_one()

    async def run(user_id: int, mutation_id: str, args: dict[str, object]) -> str | None:
        result = await SyncMutations.run_async(
            session=database,
            user_id=user_id,
            mutation_id=mutation_id,
            name="playlist.rename",
            args=args,
        )
        if result.is_ok():
            await database.commit()
            return None
        await database.rollback()
        return result.message()

    assert await run(OWNER_ID, "m1", {"publicId": public_id, "name": "  Summer  "}) is None
    applied = await _max_seq(database)
    # A resend after a lost acknowledgement is accepted without writing again.
    assert await run(OWNER_ID, "m1", {"publicId": public_id, "name": "Summer"}) is None
    assert await _max_seq(database) == applied

    assert await run(OTHER_ID, "m2", {"publicId": public_id, "name": "Mine"}) == (
        "SYNC_PLAYLIST_FORBIDDEN"
    )
    assert await run(OWNER_ID, "m3", {"publicId": public_id, "name": "   "}) == (
        "SYNC_PLAYLIST_NAME_REQUIRED"
    )
    assert await run(OWNER_ID, "m4", {"publicId": "missing", "name": "X"}) == (
        "SYNC_PLAYLIST_NOT_FOUND"
    )
    assert await run(OWNER_ID, "m5", {"publicId": public_id}) == "SYNC_INVALID_ARGUMENTS"
    # A rejected mutation leaves no claim behind, so a corrected retry can run.
    assert await run(OWNER_ID, "m3", {"publicId": public_id, "name": "Autumn"}) is None

    name = (
        await database.execute(
            text("SELECT name FROM core.playlist WHERE id = :id"), {"id": playlist_id}
        )
    ).scalar_one()
    assert name == "Autumn"
    assert await _max_seq(database) == applied + 1


async def test_impact_follows_library_and_entities(database: AsyncSession) -> None:
    await _install(database)
    playlist_id = await _playlist(database)
    start = await _max_seq(database)

    await database.execute(
        insert(shared_metadata.tables["core.user_library_media"]),
        dict(user_id=OTHER_ID, media_id=playlist_id),
    )
    await database.commit()
    added = await _changes(database, after=start)

    other = await SyncImpactResolver.resolve_async(
        session=database, user_id=OTHER_ID, changes=added
    )
    assert other.is_ok(), other.info()
    assert other.result().library == {playlist_id}
    assert playlist_id in other.result().linked
    owner = await SyncImpactResolver.resolve_async(
        session=database, user_id=OWNER_ID, changes=added
    )
    assert owner.is_ok(), owner.info()
    assert owner.result().library == set()

    playlists = shared_metadata.tables["core.playlist"]
    cursor = added[-1].seq
    await database.execute(
        update(playlists).where(playlists.c.id == playlist_id).values(name="Summer")
    )
    await database.commit()
    renamed = await SyncImpactResolver.resolve_async(
        session=database, user_id=OTHER_ID, changes=await _changes(database, after=cursor)
    )
    assert renamed.is_ok(), renamed.info()
    assert playlist_id in renamed.result().entities


async def test_playlist_create_add_and_remove_mutations(
    database: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await _install(database)

    async def placeholder(session: AsyncSession, filename: str) -> Result[SimpleNamespace]:
        return Result[SimpleNamespace].ok(SimpleNamespace(id=1))

    # The real placeholder is uploaded to object storage, which tests do not run.
    monkeypatch.setattr(Image, "ensure_default_image_async", placeholder)
    song_id = await _playlist(database, name="Stands in for a song")
    song_public_id = (
        await database.execute(
            text("SELECT public_id FROM core.media WHERE id = :id"), {"id": song_id}
        )
    ).scalar_one()
    playlist_public_id = "A" * 31 + "b"

    async def run(
        user_id: int, mutation_id: str, name: str, args: Mapping[str, object]
    ) -> str | None:
        result = await SyncMutations.run_async(
            session=database, user_id=user_id, mutation_id=mutation_id, name=name, args=dict(args)
        )
        if result.is_ok():
            await database.commit()
            return None
        await database.rollback()
        return result.message()

    assert await run(OWNER_ID, "c0", "playlist.create", {"publicId": "short", "name": "X"}) == (
        "SYNC_INVALID_PUBLIC_ID"
    )
    # The client sends ``at`` for its own replay; the server ignores it.
    create = {"publicId": playlist_public_id, "name": " Mix ", "at": "2026-01-01T00:00:00Z"}
    assert await run(OWNER_ID, "c1", "playlist.create", create) is None
    assert await run(OWNER_ID, "c2", "playlist.create", create) == "SYNC_PUBLIC_ID_TAKEN"
    created = (
        await database.execute(
            text(
                "SELECT p.id, p.name, p.owner_id, c.role_key, l.user_id "
                "FROM core.media m JOIN core.playlist p ON p.id = m.id "
                "JOIN core.playlist_contributor c ON c.playlist_id = p.id "
                "JOIN core.user_library_media l ON l.media_id = p.id "
                "WHERE m.public_id = :public_id"
            ),
            {"public_id": playlist_public_id},
        )
    ).one()
    assert tuple(created[1:]) == ("Mix", OWNER_ID, 1, OWNER_ID)
    playlist_id = created[0]

    async def entries() -> list[int]:
        rows = await database.execute(
            text(
                "SELECT media_id FROM core.playlist_media WHERE playlist_id = :id ORDER BY position"
            ),
            {"id": playlist_id},
        )
        return [row[0] for row in rows]

    add = {"playlistPublicId": playlist_public_id, "mediaPublicId": song_public_id}
    assert await run(OWNER_ID, "a1", "playlist.addMedia", add) is None
    # Adding it again is accepted and changes nothing.
    assert await run(OWNER_ID, "a2", "playlist.addMedia", add) is None
    assert await entries() == [song_id]
    assert await run(OTHER_ID, "a3", "playlist.addMedia", add) == "SYNC_PLAYLIST_FORBIDDEN"
    assert await run(
        OWNER_ID, "a4", "playlist.addMedia", {**add, "mediaPublicId": playlist_public_id}
    ) == ("SYNC_PLAYLIST_SELF_REFERENCE")
    assert await run(OWNER_ID, "a5", "playlist.addMedia", {**add, "mediaPublicId": "nope"}) == (
        "SYNC_MEDIA_NOT_FOUND"
    )

    start = await _max_seq(database)
    assert await run(OTHER_ID, "r1", "playlist.removeMedia", add) == "SYNC_PLAYLIST_FORBIDDEN"
    assert await run(OWNER_ID, "r2", "playlist.removeMedia", add) is None
    assert await entries() == []
    removed = await _changes(database, after=start)
    impact = await SyncImpactResolver.resolve_async(
        session=database, user_id=OWNER_ID, changes=removed
    )
    assert impact.is_ok(), impact.info()
    assert playlist_id in impact.result().entities
