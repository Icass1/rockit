"""Queries of the sync engine: the change log, a user's synced graph, and mutations."""

from dataclasses import dataclass
from datetime import datetime
from typing import Any, NamedTuple

from sqlalchemy import (
    ARRAY,
    Integer,
    String,
    any_,
    delete,
    exists,
    insert,
    literal,
    or_,
    select,
    text,
    true,
    union,
    union_all,
    update,
)
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import ColumnElement

from core.access.collectionAccess import CollectionAccess
from core.access.db.shared_metadata import shared_metadata
from core.enums.playlistContributorRoleEnum import PlaylistContributorRoleEnum
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


def _any_id(column: ColumnElement[int], ids: list[int]) -> ColumnElement[bool]:
    """``column = ANY(:ids)``: one bound array, so the list may hold any number of ids.

    ``IN (...)`` binds one parameter per id, and asyncpg rejects more than 32,767.
    """
    return column == any_(literal(list(ids), ARRAY(Integer)))


def _any_public_id(column: ColumnElement[str], ids: list[str]) -> ColumnElement[bool]:
    """``column = ANY(:ids)`` for public ids; see ``_any_id``."""
    return column == any_(literal(list(ids), ARRAY(String)))


@dataclass(frozen=True)
class SyncChangeRecord:
    seq: int
    table_name: str
    op: str
    row_data: dict[str, Any]
    old_data: dict[str, Any] | None


# Named tuples rather than dataclasses: a bootstrap holds one per synced media
# while it runs, and tuples of plain values are left out of garbage collection.
class SyncMediaRef(NamedTuple):
    id: int
    public_id: str
    media_type_key: int


class SyncLibraryRecord(NamedTuple):
    media: SyncMediaRef
    added_at: datetime


class SyncEdgeRecord(NamedTuple):
    parent_id: int
    child: SyncMediaRef
    position: int
    added_at: datetime


@dataclass(frozen=True)
class SyncPlaylistAccessRecord:
    playlist_id: int
    can_edit: bool


class SyncAccess:
    @staticmethod
    @safe_async
    async def log_bounds_async(session: AsyncSession) -> Result[tuple[int, int]]:
        """Return the lowest and highest sequence numbers still in the change log."""
        row = (
            await session.execute(
                text(
                    "SELECT COALESCE(MIN(seq), 0), COALESCE(MAX(seq), 0) FROM sync.change "
                    "WHERE seq IS NOT NULL"
                )
            )
        ).one()
        return Result[tuple[int, int]].ok((int(row[0]), int(row[1])))

    @staticmethod
    @safe_async
    async def log_length_async(session: AsyncSession) -> Result[int]:
        """Return how many rows the change log holds."""
        count = (await session.execute(text("SELECT count(*) FROM sync.change"))).scalar_one()
        return Result[int].ok(int(count))

    @staticmethod
    @safe_async
    async def changes_since_async(
        session: AsyncSession, after_seq: int, limit: int
    ) -> Result[list[SyncChangeRecord]]:
        """Read changes after a cursor, oldest first."""
        rows = (
            await session.execute(
                text(
                    "SELECT seq, table_name, op, row_data, old_data FROM sync.change "
                    "WHERE seq > :after ORDER BY seq LIMIT :limit"
                ),
                {"after": after_seq, "limit": limit},
            )
        ).all()
        return Result[list[SyncChangeRecord]].ok(
            [
                SyncChangeRecord(
                    seq=int(row[0]),
                    table_name=str(row[1]),
                    op=str(row[2]),
                    row_data=dict(row[3]),
                    old_data=dict(row[4]) if row[4] is not None else None,
                )
                for row in rows
            ]
        )

    @staticmethod
    @safe_async
    async def library_async(session: AsyncSession, user_id: int) -> Result[list[SyncLibraryRecord]]:
        """Return every library entry of a user with the media's public identity."""
        library = shared_metadata.tables["core.user_library_media"]
        media = shared_metadata.tables["core.media"]
        rows = (
            await session.execute(
                select(
                    media.c.id,
                    media.c.public_id,
                    media.c.media_type_key,
                    library.c.date_added,
                )
                .join(media, media.c.id == library.c.media_id)
                .where(library.c.user_id == user_id)
            )
        ).all()
        return Result[list[SyncLibraryRecord]].ok(
            [
                SyncLibraryRecord(
                    media=SyncMediaRef(id=row[0], public_id=row[1], media_type_key=row[2]),
                    added_at=row[3],
                )
                for row in rows
            ]
        )

    @staticmethod
    @safe_async
    async def library_entries_async(
        session: AsyncSession, user_id: int, media_ids: list[int]
    ) -> Result[dict[int, datetime]]:
        """Return which of the given media are in the user's library, with their date."""
        if not media_ids:
            return Result[dict[int, datetime]].ok({})
        library = shared_metadata.tables["core.user_library_media"]
        rows = (
            await session.execute(
                select(library.c.media_id, library.c.date_added).where(
                    library.c.user_id == user_id, _any_id(library.c.media_id, media_ids)
                )
            )
        ).all()
        return Result[dict[int, datetime]].ok({row[0]: row[1] for row in rows})

    @staticmethod
    @safe_async
    async def graph_async(
        session: AsyncSession, user_id: int, root_ids: list[int], with_likes: bool = False
    ) -> Result[list[SyncMediaRef]]:
        """Return the roots and every media reachable from them that the user may see.

        ``with_likes`` adds the media the user likes to the roots, in the same query.
        """
        if not root_ids and not with_likes:
            return Result[list[SyncMediaRef]].ok([])
        _, edges, visible = CollectionAccess.search_sources(user_id=user_id)
        media = shared_metadata.tables["core.media"]
        roots = _any_id(media.c.id, root_ids)
        if with_likes:
            likes = shared_metadata.tables["core.user_liked_media"]
            roots = or_(
                roots, media.c.id.in_(select(likes.c.media_id).where(likes.c.user_id == user_id))
            )
        reachable = select(media.c.id).where(roots, visible).cte("sync_reachable", recursive=True)
        # UNION (not UNION ALL) keeps each media once, which also stops cycles.
        reachable = reachable.union(
            select(media.c.id)
            .select_from(edges)
            .join(reachable, reachable.c.id == edges.c.parent_id)
            .join(media, media.c.id == edges.c.media_id)
            .where(visible)
        )
        rows = (
            await session.execute(
                select(media.c.id, media.c.public_id, media.c.media_type_key).join(
                    reachable, reachable.c.id == media.c.id
                )
            )
        ).all()
        return Result[list[SyncMediaRef]].ok(
            [SyncMediaRef(id=row[0], public_id=row[1], media_type_key=row[2]) for row in rows]
        )

    @staticmethod
    @safe_async
    async def holds_any_async(
        session: AsyncSession,
        user_id: int,
        ids: list[int],
        subscriptions: list[str],
        album_ids: list[int] | None = None,
    ) -> Result[bool]:
        """Whether the user's library, likes or subscriptions may reach any of ``ids``.

        One query that walks up from the ids, through the albums of songs and the
        playlists that list them, to a library entry, a like or a subscribed collection.
        It also starts from the songs of ``album_ids``, whose rows point at their
        album's catalog row. It ignores visibility and disabled entries, so it may
        answer yes for media the graph would leave out, never no for media it keeps.
        """
        if not ids and not album_ids:
            return Result[bool].ok(False)
        song = shared_metadata.tables["core.song"]
        members = shared_metadata.tables["core.playlist_media"]
        library = shared_metadata.tables["core.user_library_media"]
        likes = shared_metadata.tables["core.user_liked_media"]
        media = shared_metadata.tables["core.media"]
        start = select(media.c.id).where(_any_id(media.c.id, ids))
        if album_ids:
            seeds = union(
                start, select(song.c.id).where(_any_id(song.c.album_id, album_ids))
            ).subquery("sync_seeds")
            start = select(seeds.c.id)
        up = start.cte("sync_up", recursive=True)
        # LATERAL looks each media's parents up by index, rather than letting the
        # planner scan every playlist entry at each step.
        parents = union_all(
            select(song.c.album_id.label("parent_id")).where(
                song.c.id == up.c.id, song.c.album_id.is_not(None)
            ),
            select(members.c.playlist_id).where(members.c.media_id == up.c.id),
        ).lateral("sync_parents")
        # UNION (not UNION ALL) stops at media already seen, so cycles end.
        up = up.union(select(parents.c.parent_id).select_from(up).join(parents, true()))
        held = or_(
            exists(
                select(library.c.media_id).where(
                    library.c.user_id == user_id, library.c.media_id == up.c.id
                )
            ),
            exists(
                select(likes.c.media_id).where(
                    likes.c.user_id == user_id, likes.c.media_id == up.c.id
                )
            ),
            up.c.id.in_(
                select(media.c.id).where(
                    media.c.public_id == any_(literal(list(subscriptions), ARRAY(String)))
                )
            ),
        )
        found = await session.execute(select(exists(select(up.c.id).where(held))))
        return Result[bool].ok(bool(found.scalar()))

    @staticmethod
    @safe_async
    async def song_albums_async(
        session: AsyncSession, song_ids: list[int]
    ) -> Result[dict[int, int]]:
        """Return the album of each given song that has one."""
        if not song_ids:
            return Result[dict[int, int]].ok({})
        song = shared_metadata.tables["core.song"]
        rows = (
            await session.execute(
                select(song.c.id, song.c.album_id).where(
                    _any_id(song.c.id, song_ids), song.c.album_id.is_not(None)
                )
            )
        ).all()
        return Result[dict[int, int]].ok({row[0]: row[1] for row in rows})

    @staticmethod
    @safe_async
    async def playlist_members_async(
        session: AsyncSession, playlist_ids: list[int]
    ) -> Result[dict[int, list[int]]]:
        """Return the users who own or contribute to each given playlist."""
        if not playlist_ids:
            return Result[dict[int, list[int]]].ok({})
        contributor = shared_metadata.tables["core.playlist_contributor"]
        playlist = shared_metadata.tables["core.playlist"]
        rows = (
            await session.execute(
                union(
                    select(contributor.c.playlist_id, contributor.c.user_id).where(
                        _any_id(contributor.c.playlist_id, playlist_ids)
                    ),
                    select(playlist.c.id, playlist.c.owner_id).where(
                        _any_id(playlist.c.id, playlist_ids), playlist.c.owner_id.is_not(None)
                    ),
                )
            )
        ).all()
        members: dict[int, list[int]] = {}
        for playlist_id, user_id in rows:
            members.setdefault(playlist_id, []).append(user_id)
        return Result[dict[int, list[int]]].ok(members)

    @staticmethod
    @safe_async
    async def album_songs_async(session: AsyncSession, album_ids: list[int]) -> Result[list[int]]:
        """Return the songs of the given albums; ids that are no album have none."""
        if not album_ids:
            return Result[list[int]].ok([])
        song = shared_metadata.tables["core.song"]
        rows = (
            await session.execute(select(song.c.id).where(_any_id(song.c.album_id, album_ids)))
        ).all()
        return Result[list[int]].ok([row[0] for row in rows])

    @staticmethod
    @safe_async
    async def edges_async(
        session: AsyncSession, user_id: int, parent_ids: list[int]
    ) -> Result[list[SyncEdgeRecord]]:
        """Return the visible direct children of several collections, in order."""
        if not parent_ids:
            return Result[list[SyncEdgeRecord]].ok([])
        _, edges, visible = CollectionAccess.search_sources(user_id=user_id)
        media = shared_metadata.tables["core.media"]
        rows = (
            await session.execute(
                select(
                    edges.c.parent_id,
                    media.c.id,
                    media.c.public_id,
                    media.c.media_type_key,
                    edges.c.position,
                    edges.c.added_at,
                )
                .select_from(edges)
                .join(media, media.c.id == edges.c.media_id)
                .where(_any_id(edges.c.parent_id, parent_ids), visible)
                .order_by(edges.c.parent_id, edges.c.position, media.c.id)
            )
        ).all()
        return Result[list[SyncEdgeRecord]].ok(
            [
                SyncEdgeRecord(
                    parent_id=row[0],
                    child=SyncMediaRef(id=row[1], public_id=row[2], media_type_key=row[3]),
                    position=row[4],
                    added_at=row[5],
                )
                for row in rows
            ]
        )

    @staticmethod
    @safe_async
    async def media_refs_async(
        session: AsyncSession, ids: list[int] | None = None, public_ids: list[str] | None = None
    ) -> Result[list[SyncMediaRef]]:
        """Resolve media by internal or public identifiers in one query."""
        media = shared_metadata.tables["core.media"]
        conditions: list[ColumnElement[bool]] = []
        if ids:
            conditions.append(_any_id(media.c.id, ids))
        if public_ids:
            conditions.append(_any_public_id(media.c.public_id, public_ids))
        if not conditions:
            return Result[list[SyncMediaRef]].ok([])
        rows = (
            await session.execute(
                select(media.c.id, media.c.public_id, media.c.media_type_key).where(
                    or_(*conditions)
                )
            )
        ).all()
        return Result[list[SyncMediaRef]].ok(
            [SyncMediaRef(id=row[0], public_id=row[1], media_type_key=row[2]) for row in rows]
        )

    @staticmethod
    @safe_async
    async def credited_media_async(
        session: AsyncSession, artist_ids: list[int]
    ) -> Result[list[int]]:
        """Return the albums, songs and videos that credit any of the given artists."""
        if not artist_ids:
            return Result[list[int]].ok([])
        album_artist = shared_metadata.tables["core.album_artist"]
        song_artist = shared_metadata.tables["core.song_artist"]
        video_artist = shared_metadata.tables["core.video_artist"]
        rows = (
            await session.execute(
                union(
                    select(album_artist.c.album_id).where(
                        _any_id(album_artist.c.artist_id, artist_ids)
                    ),
                    select(song_artist.c.song_id).where(
                        _any_id(song_artist.c.artist_id, artist_ids)
                    ),
                    select(video_artist.c.video_id).where(
                        _any_id(video_artist.c.artist_id, artist_ids)
                    ),
                )
            )
        ).all()
        return Result[list[int]].ok([row[0] for row in rows])

    @staticmethod
    @safe_async
    async def playlist_access_async(
        session: AsyncSession, public_id: str, user_id: int
    ) -> Result[SyncPlaylistAccessRecord]:
        """Return a playlist's id and whether the user may edit it.

        Locks the playlist row until the transaction ends, so edits of one
        playlist from several devices run one after another (appends read the
        last position, reorders the whole order).
        """
        media = shared_metadata.tables["core.media"]
        playlist = shared_metadata.tables["core.playlist"]
        contributors = shared_metadata.tables["core.playlist_contributor"]
        editor = exists(
            select(contributors.c.playlist_id).where(
                contributors.c.playlist_id == playlist.c.id,
                contributors.c.user_id == user_id,
                contributors.c.role_key.in_(
                    (
                        PlaylistContributorRoleEnum.OWNER.value,
                        PlaylistContributorRoleEnum.EDITOR.value,
                    )
                ),
            )
        )
        row = (
            await session.execute(
                select(playlist.c.id, or_(playlist.c.owner_id == user_id, editor))
                .join(media, media.c.id == playlist.c.id)
                .where(media.c.public_id == public_id)
                .with_for_update(of=playlist)
            )
        ).first()
        if row is None:
            return Result(code=ResultCode.NOT_FOUND, message="Playlist not found")
        return Result[SyncPlaylistAccessRecord].ok(
            SyncPlaylistAccessRecord(playlist_id=row[0], can_edit=bool(row[1]))
        )

    @staticmethod
    @safe_async
    async def rename_playlist_async(
        session: AsyncSession, playlist_id: int, name: str
    ) -> Result[bool]:
        """Rename a playlist; the change-log trigger records the edit."""
        playlist = shared_metadata.tables["core.playlist"]
        await session.execute(
            update(playlist).where(playlist.c.id == playlist_id).values(name=name)
        )
        return Result[bool].ok(True)

    @staticmethod
    @safe_async
    async def public_id_exists_async(session: AsyncSession, public_id: str) -> Result[bool]:
        """Return whether any media already uses a public identifier."""
        media = shared_metadata.tables["core.media"]
        found = (
            await session.execute(select(exists().where(media.c.public_id == public_id)))
        ).scalar_one()
        return Result[bool].ok(bool(found))

    @staticmethod
    @safe_async
    async def add_playlist_owner_async(
        session: AsyncSession, playlist_id: int, user_id: int
    ) -> Result[bool]:
        """Make a user the owner of a new playlist and put it in their library."""
        contributors = shared_metadata.tables["core.playlist_contributor"]
        library = shared_metadata.tables["core.user_library_media"]
        await session.execute(
            insert(contributors).values(
                playlist_id=playlist_id,
                user_id=user_id,
                role_key=PlaylistContributorRoleEnum.OWNER.value,
            )
        )
        await session.execute(
            pg_insert(library)
            .values(user_id=user_id, media_id=playlist_id)
            .on_conflict_do_nothing(constraint="uq_user_library_media")
        )
        return Result[bool].ok(True)

    @staticmethod
    @safe_async
    async def playlist_has_media_async(
        session: AsyncSession, playlist_id: int, media_id: int
    ) -> Result[bool]:
        """Return whether a playlist already holds a media."""
        members = shared_metadata.tables["core.playlist_media"]
        found = (
            await session.execute(
                select(
                    exists().where(
                        members.c.playlist_id == playlist_id, members.c.media_id == media_id
                    )
                )
            )
        ).scalar_one()
        return Result[bool].ok(bool(found))

    @staticmethod
    @safe_async
    async def remove_playlist_media_async(
        session: AsyncSession, playlist_id: int, media_id: int
    ) -> Result[int]:
        """Remove every entry of a media from a playlist; returns how many were removed.

        Per-user expanded and disabled flags of those entries go with them (ON DELETE
        CASCADE).
        """
        members = shared_metadata.tables["core.playlist_media"]
        result = await session.execute(
            delete(members).where(
                members.c.playlist_id == playlist_id, members.c.media_id == media_id
            )
        )
        return Result[int].ok(int(getattr(result, "rowcount", 0) or 0))

    @staticmethod
    @safe_async
    async def playlists_of_entries_async(
        session: AsyncSession, entry_ids: list[int]
    ) -> Result[list[int]]:
        """Return the playlists that hold the given playlist entries."""
        if not entry_ids:
            return Result[list[int]].ok([])
        members = shared_metadata.tables["core.playlist_media"]
        rows = (
            await session.execute(
                select(members.c.playlist_id).where(_any_id(members.c.id, entry_ids)).distinct()
            )
        ).all()
        return Result[list[int]].ok([row[0] for row in rows])

    @staticmethod
    @safe_async
    async def is_playlist_owner_async(
        session: AsyncSession, playlist_id: int, user_id: int
    ) -> Result[bool]:
        """Return whether the user owns a playlist, by its owner column or an owner role."""
        playlist = shared_metadata.tables["core.playlist"]
        contributors = shared_metadata.tables["core.playlist_contributor"]
        owner_role = exists(
            select(contributors.c.playlist_id).where(
                contributors.c.playlist_id == playlist.c.id,
                contributors.c.user_id == user_id,
                contributors.c.role_key == PlaylistContributorRoleEnum.OWNER.value,
            )
        )
        found = (
            await session.execute(
                select(or_(playlist.c.owner_id == user_id, owner_role)).where(
                    playlist.c.id == playlist_id
                )
            )
        ).scalar_one_or_none()
        return Result[bool].ok(bool(found))

    @staticmethod
    @safe_async
    async def delete_playlist_async(session: AsyncSession, playlist_id: int) -> Result[bool]:
        """Delete a playlist, its library entries and its entries in other playlists.

        Its own entries, contributors and disabled flags go with it (ON DELETE
        CASCADE). The media row stays, as other features still reference it.
        """
        playlist = shared_metadata.tables["core.playlist"]
        members = shared_metadata.tables["core.playlist_media"]
        library = shared_metadata.tables["core.user_library_media"]
        await session.execute(delete(library).where(library.c.media_id == playlist_id))
        await session.execute(delete(members).where(members.c.media_id == playlist_id))
        await session.execute(delete(playlist).where(playlist.c.id == playlist_id))
        return Result[bool].ok(True)

    @staticmethod
    @safe_async
    async def playlist_entries_async(
        session: AsyncSession, playlist_id: int
    ) -> Result[list[tuple[int, int, int]]]:
        """Return ``(entry id, media id, position)`` of every entry of a playlist, in order."""
        members = shared_metadata.tables["core.playlist_media"]
        rows = (
            await session.execute(
                select(members.c.id, members.c.media_id, members.c.position)
                .where(members.c.playlist_id == playlist_id)
                .order_by(members.c.position, members.c.media_id)
            )
        ).all()
        return Result[list[tuple[int, int, int]]].ok([(row[0], row[1], row[2]) for row in rows])

    @staticmethod
    @safe_async
    async def set_entry_positions_async(
        session: AsyncSession, positions: dict[int, int]
    ) -> Result[bool]:
        """Give playlist entries new positions, keyed by entry id."""
        if not positions:
            return Result[bool].ok(True)
        members = shared_metadata.tables["core.playlist_media"]
        for entry_id, position in positions.items():
            await session.execute(
                update(members).where(members.c.id == entry_id).values(position=position)
            )
        return Result[bool].ok(True)

    @staticmethod
    @safe_async
    async def set_entries_disabled_async(
        session: AsyncSession, user_id: int, entry_ids: list[int], disabled: bool
    ) -> Result[bool]:
        """Hide playlist entries from one user, or show them again."""
        if not entry_ids:
            return Result[bool].ok(True)
        flags = shared_metadata.tables["core.playlist_media_disabled"]
        if disabled:
            await session.execute(
                pg_insert(flags)
                .values([dict(playlist_media_id=i, user_id=user_id) for i in entry_ids])
                .on_conflict_do_nothing()
            )
        else:
            await session.execute(
                delete(flags).where(
                    flags.c.user_id == user_id, _any_id(flags.c.playlist_media_id, entry_ids)
                )
            )
        return Result[bool].ok(True)

    @staticmethod
    @safe_async
    async def user_id_async(session: AsyncSession, public_id: str) -> Result[int]:
        """Return the internal id of a user by public id; NOT_FOUND if there is none."""
        users = shared_metadata.tables["core.user"]
        found = (
            await session.execute(select(users.c.id).where(users.c.public_id == public_id))
        ).scalar_one_or_none()
        if found is None:
            return Result(code=ResultCode.NOT_FOUND, message="User not found")
        return Result[int].ok(found)

    @staticmethod
    @safe_async
    async def set_contributor_async(
        session: AsyncSession, playlist_id: int, user_id: int, role_key: int
    ) -> Result[bool]:
        """Add a contributor to a playlist, or change the role of one already there."""
        contributors = shared_metadata.tables["core.playlist_contributor"]
        await session.execute(
            pg_insert(contributors)
            .values(playlist_id=playlist_id, user_id=user_id, role_key=role_key)
            .on_conflict_do_update(
                index_elements=[contributors.c.playlist_id, contributors.c.user_id],
                set_={"role_key": role_key},
            )
        )
        return Result[bool].ok(True)

    @staticmethod
    @safe_async
    async def remove_contributor_async(
        session: AsyncSession, playlist_id: int, user_id: int
    ) -> Result[bool]:
        """Remove a contributor from a playlist; removing one who is not there is fine."""
        contributors = shared_metadata.tables["core.playlist_contributor"]
        await session.execute(
            delete(contributors).where(
                contributors.c.playlist_id == playlist_id, contributors.c.user_id == user_id
            )
        )
        return Result[bool].ok(True)

    @staticmethod
    @safe_async
    async def add_library_media_async(
        session: AsyncSession, user_id: int, media_id: int
    ) -> Result[bool]:
        """Put a media in the user's library; one already there keeps its date."""
        library = shared_metadata.tables["core.user_library_media"]
        await session.execute(
            pg_insert(library)
            .values(user_id=user_id, media_id=media_id)
            .on_conflict_do_nothing(constraint="uq_user_library_media")
        )
        return Result[bool].ok(True)

    @staticmethod
    @safe_async
    async def remove_library_media_async(
        session: AsyncSession, user_id: int, media_id: int
    ) -> Result[bool]:
        """Take a media out of the user's library."""
        library = shared_metadata.tables["core.user_library_media"]
        await session.execute(
            delete(library).where(library.c.user_id == user_id, library.c.media_id == media_id)
        )
        return Result[bool].ok(True)

    @staticmethod
    @safe_async
    async def liked_media_async(
        session: AsyncSession, user_id: int, media_ids: list[int] | None = None
    ) -> Result[list[SyncLibraryRecord]]:
        """Return the user's likes with the date of each: those of ``media_ids``, or all."""
        likes = shared_metadata.tables["core.user_liked_media"]
        media = shared_metadata.tables["core.media"]
        statement = (
            select(media.c.id, media.c.public_id, media.c.media_type_key, likes.c.date_added)
            .join(media, media.c.id == likes.c.media_id)
            .where(likes.c.user_id == user_id)
        )
        if media_ids is not None:
            if not media_ids:
                return Result[list[SyncLibraryRecord]].ok([])
            statement = statement.where(_any_id(likes.c.media_id, media_ids))
        rows = (await session.execute(statement)).all()
        return Result[list[SyncLibraryRecord]].ok(
            [
                SyncLibraryRecord(
                    media=SyncMediaRef(id=row[0], public_id=row[1], media_type_key=row[2]),
                    added_at=row[3],
                )
                for row in rows
            ]
        )

    @staticmethod
    @safe_async
    async def liked_media_ids_async(session: AsyncSession, user_id: int) -> Result[list[int]]:
        """Return the ids of every media the user likes."""
        likes = shared_metadata.tables["core.user_liked_media"]
        rows = await session.scalars(select(likes.c.media_id).where(likes.c.user_id == user_id))
        return Result[list[int]].ok(list(rows.all()))

    @staticmethod
    @safe_async
    async def add_likes_async(
        session: AsyncSession, user_id: int, media_ids: list[int]
    ) -> Result[bool]:
        """Like media; one already liked keeps its date."""
        if not media_ids:
            return Result[bool].ok(True)
        likes = shared_metadata.tables["core.user_liked_media"]
        await session.execute(
            pg_insert(likes)
            .values([{"user_id": user_id, "media_id": media_id} for media_id in media_ids])
            .on_conflict_do_nothing(constraint="uq_user_liked_media")
        )
        return Result[bool].ok(True)

    @staticmethod
    @safe_async
    async def remove_likes_async(
        session: AsyncSession, user_id: int, media_ids: list[int]
    ) -> Result[bool]:
        """Stop liking media."""
        if not media_ids:
            return Result[bool].ok(True)
        likes = shared_metadata.tables["core.user_liked_media"]
        await session.execute(
            delete(likes).where(likes.c.user_id == user_id, _any_id(likes.c.media_id, media_ids))
        )
        return Result[bool].ok(True)

    @staticmethod
    @safe_async
    async def claim_mutation_async(
        session: AsyncSession, mutation_id: str, user_id: int
    ) -> Result[bool]:
        """Record a mutation id in the current transaction; False if it already ran."""
        row = (
            await session.execute(
                text(
                    "INSERT INTO sync.applied_mutation (mutation_id, user_id) "
                    "VALUES (:mutation_id, :user_id) ON CONFLICT DO NOTHING RETURNING mutation_id"
                ),
                {"mutation_id": mutation_id, "user_id": user_id},
            )
        ).first()
        return Result[bool].ok(row is not None)
