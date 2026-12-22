"""The user's library and every album, playlist and playable media it reaches.

Five client tables: ``library`` (what the user saved), ``collections`` (albums and
playlists with their ordered entries), ``media`` (songs, videos, stations), and
``albums`` and ``artists``, the catalog rows songs and videos point at instead of
repeating them. The rows cover the library, the media the user likes and the
client's subscriptions, followed through every collection they contain.
"""

from collections.abc import Sequence
from typing import ClassVar

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.syncAccess import (
    SyncAccess,
    SyncChangeRecord,
    SyncLibraryRecord,
    SyncMediaRef,
)
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.framework.sync.features.media.mediaImpact import SyncImpactResolver
from core.framework.sync.features.media.mediaRows import (
    ALBUMS_TABLE,
    ARTISTS_TABLE,
    COLLECTIONS_TABLE,
    LIBRARY_TABLE,
    MEDIA_TABLE,
    SyncRows,
    table_of,
)
from core.framework.sync.syncRegistry import register_sync_source
from core.framework.sync.syncSource import (
    SyncBatch,
    SyncContext,
    SyncSnapshot,
    SyncSource,
)
from core.responses.sync.syncServerMessages import SyncRowOp
from logger import getLogger
from result import Result

logger = getLogger(__name__)

ROWS_CHUNK_SIZE = 500
LIBRARY_CHUNK_SIZE = 1000


class MediaSyncSource(SyncSource):
    name: ClassVar[str] = "media"
    tables: ClassVar[tuple[str, ...]] = (
        LIBRARY_TABLE,
        COLLECTIONS_TABLE,
        MEDIA_TABLE,
        ALBUMS_TABLE,
        ARTISTS_TABLE,
    )
    watched_tables: ClassVar[tuple[str, ...]] = (
        "user_library_media",
        "user_liked_media",
        "playlist",
        "playlist_media",
        "playlist_media_disabled",
        "playlist_contributor",
        "album",
        "album_artist",
        "song",
        "song_artist",
        "video",
        "video_artist",
        "artist",
        "media",
    )

    async def snapshot_async(
        self, session: AsyncSession, context: SyncContext
    ) -> Result[SyncSnapshot]:
        library = await SyncAccess.library_async(session=session, user_id=context.user_id)
        if library.is_not_ok():
            logger.error(f"Could not read the library. {library.info()}")
            return Result[SyncSnapshot].from_result(library)
        graph = await self._graph_async(
            session=session,
            context=context,
            root_ids=[entry.media.id for entry in library.result()],
        )
        if graph.is_not_ok():
            logger.error(f"Could not read the synced graph. {graph.info()}")
            return Result[SyncSnapshot].from_result(graph)
        refs = [ref for ref in graph.result() if table_of(ref.media_type_key) is not None]
        albums = await SyncAccess.song_albums_async(
            session=session,
            song_ids=[ref.id for ref in refs if ref.media_type_key == MediaTypeEnum.SONG.value],
        )
        if albums.is_not_ok():
            logger.error(f"Could not read the albums of synced songs. {albums.info()}")
            return Result[SyncSnapshot].from_result(albums)
        album_of = albums.result()
        # Collections first, so a client shows albums and playlists before their
        # tracks. Songs follow grouped by album: a batch then reads a few albums
        # and their artists instead of one per song.
        refs.sort(
            key=lambda ref: (
                table_of(ref.media_type_key) != COLLECTIONS_TABLE,
                album_of.get(ref.id, 0),
                ref.id,
            )
        )
        entries = library.result()
        totals = {
            LIBRARY_TABLE: len(entries),
            COLLECTIONS_TABLE: sum(
                1 for ref in refs if table_of(ref.media_type_key) == COLLECTIONS_TABLE
            ),
            MEDIA_TABLE: sum(1 for ref in refs if table_of(ref.media_type_key) == MEDIA_TABLE),
        }
        # Batches build their rows when sent, so the plan holds no rows meanwhile.
        batches = [
            self._library_batch(entries=entries[start : start + LIBRARY_CHUNK_SIZE])
            for start in range(0, len(entries), LIBRARY_CHUNK_SIZE)
        ]
        # Album and artist rows go out with the first batch that needs them.
        sent: set[tuple[str, str]] = set()
        batches.extend(
            self._entity_batch(
                context=context, refs=refs[start : start + ROWS_CHUNK_SIZE], sent=sent
            )
            for start in range(0, len(refs), ROWS_CHUNK_SIZE)
        )
        return Result[SyncSnapshot].ok(SyncSnapshot(totals=totals, batches=batches))

    @staticmethod
    def _library_batch(entries: list[SyncLibraryRecord]) -> SyncBatch:
        async def build(_session: AsyncSession) -> Result[list[SyncRowOp]]:
            return Result[list[SyncRowOp]].ok([SyncRows.library_op(record=e) for e in entries])

        return SyncBatch(count=len(entries), build=build)

    @staticmethod
    def _entity_batch(
        context: SyncContext, refs: list[SyncMediaRef], sent: set[tuple[str, str]]
    ) -> SyncBatch:
        async def build(session: AsyncSession) -> Result[list[SyncRowOp]]:
            return await SyncRows.entity_ops_async(
                session=session, user_id=context.user_id, refs=refs, sent=sent
            )

        return SyncBatch(count=len(refs), build=build)

    async def changes_async(
        self, session: AsyncSession, context: SyncContext, changes: Sequence[SyncChangeRecord]
    ) -> Result[list[SyncRowOp]]:
        impact_result = await SyncImpactResolver.resolve_async(
            session=session, user_id=context.user_id, changes=changes
        )
        if impact_result.is_not_ok():
            logger.error(f"Could not resolve change impact. {impact_result.info()}")
            return Result[list[SyncRowOp]].from_result(impact_result)
        impact = impact_result.result()
        if impact.is_empty():
            return Result[list[SyncRowOp]].ok([])
        # A catalog edit (an album rename) reaches every connection. Most hold
        # nothing it touches: one indexed query rules them out before the
        # library and graph reads below. Library changes and deletions skip
        # it: they concern this user, or every client that may cache the row.
        # Likes too: a new like brings its media row, held or not.
        if not (impact.library or impact.liked or impact.deleted or impact.deleted_media):
            reach = await SyncAccess.holds_any_async(
                session=session,
                user_id=context.user_id,
                ids=list(impact.entities),
                subscriptions=list(context.subscriptions),
                album_ids=list(impact.albums),
            )
            if reach.is_not_ok():
                logger.error(f"Could not check what the change reaches. {reach.info()}")
                return Result[list[SyncRowOp]].from_result(reach)
            if not reach.result():
                return Result[list[SyncRowOp]].ok([])
        # Songs point at their album's catalog row: rebuilding the held ones sends
        # the changed album (and its artists) along with them.
        if impact.albums:
            songs = await SyncAccess.album_songs_async(
                session=session, album_ids=list(impact.albums)
            )
            if songs.is_not_ok():
                logger.error(f"Could not resolve the songs of changed albums. {songs.info()}")
                return Result[list[SyncRowOp]].from_result(songs)
            impact.entities.update(songs.result())
        library = await SyncAccess.library_async(session=session, user_id=context.user_id)
        if library.is_not_ok():
            logger.error(f"Could not read the library. {library.info()}")
            return Result[list[SyncRowOp]].from_result(library)
        library_by_id = {entry.media.id: entry for entry in library.result()}
        graph = await self._graph_async(
            session=session, context=context, root_ids=list(library_by_id)
        )
        if graph.is_not_ok():
            logger.error(f"Could not read the synced graph. {graph.info()}")
            return Result[list[SyncRowOp]].from_result(graph)
        held = {ref.id: ref for ref in graph.result()}

        ops: list[SyncRowOp] = []
        removed = [media_id for media_id in impact.library if media_id not in library_by_id]
        removed_refs = await SyncAccess.media_refs_async(session=session, ids=removed)
        if removed_refs.is_not_ok():
            logger.error(f"Could not resolve removed library media. {removed_refs.info()}")
            return Result[list[SyncRowOp]].from_result(removed_refs)
        ops.extend(
            SyncRowOp(table=LIBRARY_TABLE, key=ref.public_id, value=None)
            for ref in removed_refs.result()
        )
        ops.extend(
            SyncRows.library_op(record=library_by_id[media_id])
            for media_id in impact.library
            if media_id in library_by_id
        )

        to_build: dict[int, SyncMediaRef] = {
            media_id: held[media_id]
            for media_id in impact.entities | impact.library
            if media_id in held
        }
        linked = [media_id for media_id in impact.linked if media_id in held]
        if linked:
            subtree = await SyncAccess.graph_async(
                session=session, user_id=context.user_id, root_ids=linked
            )
            if subtree.is_not_ok():
                logger.error(f"Could not read linked media. {subtree.info()}")
                return Result[list[SyncRowOp]].from_result(subtree)
            to_build.update({ref.id: ref for ref in subtree.result()})
        # A library item the user can no longer see (e.g. a playlist made private).
        hidden = [
            library_by_id[media_id].media
            for media_id in impact.entities
            if media_id in library_by_id and media_id not in held
        ]
        for ref in hidden:
            table = table_of(ref.media_type_key)
            if table is not None:
                ops.append(SyncRowOp(table=table, key=ref.public_id, value=None))

        # Deleted albums and playlists the connection no longer holds. The client
        # may still have them (in its library until now, or cached after opening
        # them), so they are deleted everywhere; a client without them ignores it.
        gone = await SyncAccess.media_refs_async(
            session=session, ids=[media_id for media_id in impact.deleted if media_id not in held]
        )
        if gone.is_not_ok():
            logger.error(f"Could not resolve deleted collections. {gone.info()}")
            return Result[list[SyncRowOp]].from_result(gone)
        deleted = {ref.public_id: ref.media_type_key for ref in gone.result()}
        deleted.update(impact.deleted_media)
        held_public_ids = {ref.public_id for ref in held.values()}
        for public_id, type_key in deleted.items():
            table = table_of(type_key)
            if table is not None and public_id not in held_public_ids:
                ops.append(SyncRowOp(table=table, key=public_id, value=None))

        built = await self._build_async(
            session=session, context=context, refs=list(to_build.values())
        )
        if built.is_not_ok():
            logger.error(f"Could not build changed rows. {built.info()}")
            return built
        ops.extend(built.result())
        return Result[list[SyncRowOp]].ok(ops)

    async def rows_for_ids_async(
        self, session: AsyncSession, context: SyncContext, public_ids: list[str], deep: bool
    ) -> Result[list[SyncRowOp]]:
        found = await SyncAccess.media_refs_async(session=session, public_ids=public_ids)
        if found.is_not_ok():
            logger.error(f"Could not resolve requested media. {found.info()}")
            return Result[list[SyncRowOp]].from_result(found)
        refs = found.result()
        if deep:
            graph = await SyncAccess.graph_async(
                session=session, user_id=context.user_id, root_ids=[ref.id for ref in refs]
            )
            if graph.is_not_ok():
                logger.error(f"Could not read requested media. {graph.info()}")
                return Result[list[SyncRowOp]].from_result(graph)
            refs = graph.result()
        built = await self._build_async(session=session, context=context, refs=refs)
        if built.is_not_ok():
            logger.error(f"Could not build requested rows. {built.info()}")
            return built
        ops = built.result()
        known = {ref.public_id for ref in found.result()}
        ops.extend(
            SyncRowOp(table=MEDIA_TABLE, key=public_id, value=None)
            for public_id in public_ids
            if public_id not in known
        )
        return Result[list[SyncRowOp]].ok(ops)

    @staticmethod
    async def _build_async(
        session: AsyncSession, context: SyncContext, refs: list[SyncMediaRef]
    ) -> Result[list[SyncRowOp]]:
        """Build rows in chunks, so query parameters stay bounded."""
        ops: list[SyncRowOp] = []
        for start in range(0, len(refs), ROWS_CHUNK_SIZE):
            built = await SyncRows.entity_ops_async(
                session=session, user_id=context.user_id, refs=refs[start : start + ROWS_CHUNK_SIZE]
            )
            if built.is_not_ok():
                logger.error(f"Could not build media rows. {built.info()}")
                return built
            ops.extend(built.result())
        return Result[list[SyncRowOp]].ok(ops)

    @staticmethod
    async def _graph_async(
        session: AsyncSession, context: SyncContext, root_ids: list[int]
    ) -> Result[list[SyncMediaRef]]:
        """Everything the connection keeps: library, likes and subscriptions, deeply."""
        roots = set(root_ids)
        if context.subscriptions:
            subscribed = await SyncAccess.media_refs_async(
                session=session, public_ids=list(context.subscriptions)
            )
            if subscribed.is_not_ok():
                logger.error(f"Could not resolve subscriptions. {subscribed.info()}")
                return Result[list[SyncMediaRef]].from_result(subscribed)
            roots.update(ref.id for ref in subscribed.result())
        return await SyncAccess.graph_async(
            session=session, user_id=context.user_id, root_ids=list(roots), with_likes=True
        )


register_sync_source(MediaSyncSource())
