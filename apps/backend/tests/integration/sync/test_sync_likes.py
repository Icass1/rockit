"""Likes of slice S2 against real PostgreSQL: the source, the mutations and liked media rows."""

from collections.abc import Mapping

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from core.access.syncAccess import SyncAccess, SyncChangeRecord
from core.access.syncFixtureAccess import SyncFixtureShape
from core.access.syncSchemaAccess import SyncSchemaAccess
from core.framework.sync.features.likes.likesSource import LIKES_TABLE, LikesSyncSource
from core.framework.sync.features.media.mediaRows import MEDIA_TABLE
from core.framework.sync.features.media.mediaSource import MediaSyncSource
from core.framework.sync.syncFixture import SyncFixture
from core.framework.sync.syncMutations import SyncMutations
from core.framework.sync.syncRegistry import SyncRegistry
from core.framework.sync.syncSource import SyncContext
from core.responses.sync.syncServerMessages import SyncRowOp

OWNER_ID = 1
LIKER_ID = 2
# A few songs owned by OWNER_ID, outside LIKER_ID's library.
_SHAPE = SyncFixtureShape(
    artists=1,
    albums=1,
    songs=3,
    playlists=0,
    large_playlists=0,
    large_playlist_entries=0,
    playlist_entries=0,
)


async def _install(session: AsyncSession) -> None:
    engine = session.bind
    assert isinstance(engine, AsyncEngine)
    installed = await SyncSchemaAccess.install_async(
        engine=engine, watched_tables=SyncRegistry.watched_tables()
    )
    assert installed.is_ok(), installed.info()


async def _songs(session: AsyncSession) -> list[tuple[int, str]]:
    seeded = await SyncFixture.seed_async(session=session, user_id=OWNER_ID, shape=_SHAPE)
    assert seeded.is_ok(), seeded.info()
    await session.commit()
    rows = await session.execute(
        text(
            "SELECT m.id, m.public_id FROM core.media m JOIN core.song s ON s.id = m.id "
            "ORDER BY m.id"
        )
    )
    return [(row[0], row[1]) for row in rows]


async def _album(session: AsyncSession) -> str:
    return (
        await session.execute(
            text("SELECT m.public_id FROM core.media m JOIN core.album a ON a.id = m.id LIMIT 1")
        )
    ).scalar_one()


async def _changes(session: AsyncSession, after: int) -> list[SyncChangeRecord]:
    changes = await SyncAccess.changes_since_async(session=session, after_seq=after, limit=1000)
    assert changes.is_ok(), changes.info()
    return changes.result()


async def _max_seq(session: AsyncSession) -> int:
    bounds = await SyncAccess.log_bounds_async(session=session)
    assert bounds.is_ok(), bounds.info()
    return bounds.result()[1]


async def _liked(session: AsyncSession, user_id: int) -> set[int]:
    found = await SyncAccess.liked_media_ids_async(session=session, user_id=user_id)
    assert found.is_ok(), found.info()
    return set(found.result())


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
            mutation_id=f"like-{self.count}",
            name=name,
            args=dict(args),
        )
        if result.is_ok():
            await self.session.commit()
            return None
        await self.session.rollback()
        return result.message()


async def _ops(
    session: AsyncSession, source: LikesSyncSource | MediaSyncSource, user_id: int, after: int
) -> list[SyncRowOp]:
    ops = await source.changes_async(
        session=session,
        context=SyncContext(user_id=user_id),
        changes=await _changes(session, after=after),
    )
    assert ops.is_ok(), ops.info()
    return ops.result()


async def test_like_and_unlike_reach_the_likes_table(database: AsyncSession) -> None:
    await _install(database)
    run = _Runner(database)
    (a_id, a), (b_id, b), _ = await _songs(database)

    start = await _max_seq(database)
    assert await run(LIKER_ID, "like.add", {"mediaPublicIds": [a, b]}) is None
    assert await _liked(database, LIKER_ID) == {a_id, b_id}
    puts = await _ops(database, LikesSyncSource(), LIKER_ID, after=start)
    assert {(op.table, op.key) for op in puts} == {(LIKES_TABLE, a), (LIKES_TABLE, b)}
    assert all(op.value is not None and op.value["publicId"] == op.key for op in puts)
    # Another user's connection is not told about it.
    assert await _ops(database, LikesSyncSource(), OWNER_ID, after=start) == []

    # Liking again keeps the first date: nothing reaches the log.
    before = await _max_seq(database)
    assert await run(LIKER_ID, "like.add", {"mediaPublicIds": [a]}) is None
    assert await _max_seq(database) == before

    start = await _max_seq(database)
    assert await run(LIKER_ID, "like.remove", {"mediaPublicIds": [a]}) is None
    assert await run(LIKER_ID, "like.remove", {"mediaPublicIds": [a, "nope"]}) is None
    assert await _liked(database, LIKER_ID) == {b_id}
    deletes = await _ops(database, LikesSyncSource(), LIKER_ID, after=start)
    assert [(op.table, op.key, op.value) for op in deletes] == [(LIKES_TABLE, a, None)]

    snapshot = await LikesSyncSource().snapshot_async(
        session=database, context=SyncContext(user_id=LIKER_ID)
    )
    assert snapshot.is_ok(), snapshot.info()
    assert snapshot.result().totals == {LIKES_TABLE: 1}


async def test_like_rejects_media_that_cannot_be_liked(database: AsyncSession) -> None:
    await _install(database)
    run = _Runner(database)
    await _songs(database)

    not_found = "SYNC_MEDIA_NOT_FOUND"
    assert await run(LIKER_ID, "like.add", {"mediaPublicIds": ["nope"]}) == not_found
    assert await run(LIKER_ID, "like.add", {"mediaPublicIds": [await _album(database)]}) == (
        not_found
    )
    assert await run(LIKER_ID, "like.add", {"mediaPublicIds": []}) == not_found
    assert await _liked(database, LIKER_ID) == set()


async def test_liked_media_rows_reach_the_device(database: AsyncSession) -> None:
    await _install(database)
    run = _Runner(database)
    (a_id, a), _, (c_id, _c) = await _songs(database)

    # A like brings the media row along, though the song is not in the library.
    start = await _max_seq(database)
    assert await run(LIKER_ID, "like.add", {"mediaPublicIds": [a]}) is None
    rows = await _ops(database, MediaSyncSource(), LIKER_ID, after=start)
    assert (MEDIA_TABLE, a) in {(op.table, op.key) for op in rows if op.value is not None}

    snapshot = await MediaSyncSource().snapshot_async(
        session=database, context=SyncContext(user_id=LIKER_ID)
    )
    assert snapshot.is_ok(), snapshot.info()
    assert snapshot.result().totals[MEDIA_TABLE] == 1

    # A catalog edit of a liked song reaches the liker; one of another song does not.
    held = await SyncAccess.holds_any_async(
        session=database, user_id=LIKER_ID, ids=[a_id], subscriptions=[]
    )
    assert held.is_ok() and held.result()
    held = await SyncAccess.holds_any_async(
        session=database, user_id=LIKER_ID, ids=[c_id], subscriptions=[]
    )
    assert held.is_ok() and not held.result()

    # An unlike leaves the cached media row alone, as a library removal does.
    start = await _max_seq(database)
    assert await run(LIKER_ID, "like.remove", {"mediaPublicIds": [a]}) is None
    rows = await _ops(database, MediaSyncSource(), LIKER_ID, after=start)
    assert not [op for op in rows if op.table == MEDIA_TABLE and op.value is None]
