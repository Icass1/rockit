"""The ``/ws`` library and playlist messages that clients from before the sync engine use.

Clients built before the sync engine (the ``develop`` web app, PWA and installed
APKs) refresh their library and playlists when ``/ws`` tells them something
changed. Writes now come from REST routes, sync mutations, downloads and imports
alike, so the messages are made in one place, from the change log, whatever wrote
the rows: every client connected to this process hears about every change.

Remove this module once no supported client relies on these messages (migration
plan, S12).
"""

import asyncio
from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db import db_context
from core.access.syncAccess import SyncAccess, SyncChangeRecord
from core.framework.websocket.sendToUser import SendToUser
from core.responses.libraryMediaAddedMessage import LibraryMediaAddedMessage
from core.responses.libraryMediaRemovedMessage import LibraryMediaRemovedMessage
from core.responses.mediaAddedToPlaylistMessage import MediaAddedToPlaylistMessage
from core.responses.mediaRemovedFromPlaylistMessage import MediaRemovedFromPlaylistMessage
from core.responses.playlistCreatedMessage import PlaylistCreatedMessage
from core.responses.playlistDeletedMessage import PlaylistDeletedMessage
from core.responses.playlistRenamedMessage import PlaylistRenamedMessage
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)

# Change-log tables these messages describe; ``media`` only lends public ids of
# rows deleted in the same batch.
LEGACY_TABLES = frozenset(("playlist", "playlist_media", "user_library_media", "media"))
CHANGES_PER_READ = 500
# Old clients refetch the list on each message instead of applying it, so a burst
# for one user and one list (a sync mutation can add a whole album) is sent as its
# first message once it passes this many.
BURST_LIMIT = 20


@dataclass(frozen=True)
class LegacyMessage:
    user_id: int
    message: BaseModel
    # Messages of one kind about one list for one user, folded together in a burst.
    burst: tuple[Any, ...]


def _int(data: dict[str, Any] | None, key: str) -> int | None:
    value = None if data is None else data.get(key)
    return value if isinstance(value, int) else None


def fold_bursts(messages: Sequence[LegacyMessage]) -> list[LegacyMessage]:
    """Keep every message of a small burst, and only the first of a large one."""
    counts: defaultdict[tuple[Any, ...], int] = defaultdict(int)
    for message in messages:
        counts[message.burst] += 1
    sent: set[tuple[Any, ...]] = set()
    kept: list[LegacyMessage] = []
    for message in messages:
        if counts[message.burst] > BURST_LIMIT:
            if message.burst in sent:
                continue
            sent.add(message.burst)
        kept.append(message)
    return kept


class LegacyMessages:
    @staticmethod
    async def from_changes_async(
        session: AsyncSession, changes: Sequence[SyncChangeRecord]
    ) -> Result[list[LegacyMessage]]:
        """The messages a batch of changes means for old clients, in change order."""
        changes = [change for change in changes if change.table_name in LEGACY_TABLES]
        media_ids: set[int] = set()
        playlist_ids: set[int] = set()
        # Media rows deleted in this batch can no longer be looked up.
        deleted_public_ids: dict[int, str] = {}
        for change in changes:
            row = change.row_data
            match change.table_name:
                case "user_library_media":
                    media_ids.update(i for i in (_int(row, "media_id"),) if i is not None)
                case "playlist":
                    media_ids.update(i for i in (_int(row, "id"),) if i is not None)
                    if change.op == "U":
                        playlist_ids.update(i for i in (_int(row, "id"),) if i is not None)
                case "playlist_media":
                    ids = [i for i in (_int(row, "media_id"), _int(row, "playlist_id")) if i]
                    media_ids.update(ids)
                    playlist_ids.update(i for i in (_int(row, "playlist_id"),) if i is not None)
                case "media":
                    media_id, public_id = _int(row, "id"), row.get("public_id")
                    if change.op == "D" and media_id is not None and isinstance(public_id, str):
                        deleted_public_ids[media_id] = public_id
                case _:
                    pass
        refs = await SyncAccess.media_refs_async(session=session, ids=sorted(media_ids))
        if refs.is_not_ok():
            logger.error(f"Could not resolve media of changes. {refs.info()}")
            return Result[list[LegacyMessage]].from_result(refs)
        public_ids = {**deleted_public_ids, **{ref.id: ref.public_id for ref in refs.result()}}
        members = await SyncAccess.playlist_members_async(
            session=session, playlist_ids=sorted(playlist_ids)
        )
        if members.is_not_ok():
            logger.error(f"Could not read playlist members. {members.info()}")
            return Result[list[LegacyMessage]].from_result(members)
        members_of = members.result()

        messages: list[LegacyMessage] = []
        for change in changes:
            messages.extend(
                LegacyMessages._messages_of(
                    change=change, public_ids=public_ids, members_of=members_of
                )
            )
        return Result[list[LegacyMessage]].ok(messages)

    @staticmethod
    def _messages_of(
        change: SyncChangeRecord, public_ids: dict[int, str], members_of: dict[int, list[int]]
    ) -> list[LegacyMessage]:
        row, old = change.row_data, change.old_data
        match change.table_name:
            case "user_library_media":
                user_id = _int(row, "user_id")
                public_id = public_ids.get(_int(row, "media_id") or 0)
                if user_id is None or public_id is None or change.op == "U":
                    return []
                message: BaseModel = (
                    LibraryMediaRemovedMessage(publicId=public_id)
                    if change.op == "D"
                    else LibraryMediaAddedMessage(publicId=public_id)
                )
                return [LegacyMessage(user_id=user_id, message=message, burst=("library", user_id))]
            case "playlist":
                public_id = public_ids.get(_int(row, "id") or 0)
                owner_id = _int(row, "owner_id")
                if public_id is None:
                    return []
                if change.op == "I" and owner_id is not None:
                    created = PlaylistCreatedMessage(publicId=public_id)
                    return [LegacyMessage(user_id=owner_id, message=created, burst=(change.seq,))]
                if change.op == "D" and owner_id is not None:
                    deleted = PlaylistDeletedMessage(publicId=public_id)
                    return [LegacyMessage(user_id=owner_id, message=deleted, burst=(change.seq,))]
                name = row.get("name")
                if change.op == "U" and isinstance(name, str) and old and old.get("name") != name:
                    renamed = PlaylistRenamedMessage(publicId=public_id, name=name)
                    return [
                        LegacyMessage(user_id=user_id, message=renamed, burst=(change.seq,))
                        for user_id in members_of.get(_int(row, "id") or 0, [])
                    ]
                return []
            case "playlist_media":
                playlist_id = _int(row, "playlist_id") or 0
                public_id = public_ids.get(_int(row, "media_id") or 0)
                playlist_public_id = public_ids.get(playlist_id)
                if public_id is None or playlist_public_id is None or change.op == "U":
                    return []
                entry: BaseModel = (
                    MediaRemovedFromPlaylistMessage(
                        publicId=public_id, playlistPublicId=playlist_public_id
                    )
                    if change.op == "D"
                    else MediaAddedToPlaylistMessage(
                        publicId=public_id,
                        playlistPublicId=playlist_public_id,
                        position=_int(row, "position") or 0,
                    )
                )
                return [
                    LegacyMessage(
                        user_id=user_id,
                        message=entry,
                        burst=(change.op, user_id, playlist_id),
                    )
                    for user_id in members_of.get(playlist_id, [])
                ]
            case _:
                return []


class LegacyMessageRelay:
    """Reads the change log after a cursor and sends the messages to this process's clients."""

    def __init__(self) -> None:
        self._cursor: int | None = None
        self._wake = asyncio.Event()

    async def start_async(self) -> ResultCode:
        """Start after the newest change, so a restart does not replay old messages."""
        async with db_context.session_scope_async() as session:
            bounds = await SyncAccess.log_bounds_async(session=session)
        if bounds.is_not_ok():
            logger.error(f"Could not read the change log bounds. {bounds.info()}")
            return ResultCode(code=bounds.code(), message=bounds.message())
        self._cursor = bounds.result()[1]
        return ResultCode(code=ResultCode.OK, message="OK")

    def wake(self) -> None:
        self._wake.set()

    async def run_async(self) -> None:
        # A new event per run: an event stays bound to the loop that first awaited
        # it, and a restarted hub may run on another one. It starts set, so changes
        # committed before this run are relayed at once.
        self._wake = asyncio.Event()
        self._wake.set()
        while True:
            await self._wake.wait()
            # Cleared before reading, so a commit during the read is not lost.
            self._wake.clear()
            try:
                pumped = await self.pump_async()
                if pumped.is_not_ok():
                    logger.error(f"Could not relay legacy messages. {pumped.message()}")
            except asyncio.CancelledError:
                raise
            except Exception:
                logger.exception("Legacy message relay failed")

    async def pump_async(self) -> ResultCode:
        """Send the messages of every change after the cursor."""
        if self._cursor is None:
            started = await self.start_async()
            if started.is_not_ok():
                return started
        while True:
            async with db_context.session_scope_async() as session:
                changes = await SyncAccess.changes_since_async(
                    session=session, after_seq=self._cursor or 0, limit=CHANGES_PER_READ
                )
                if changes.is_not_ok():
                    logger.error(f"Could not read changes. {changes.info()}")
                    return ResultCode(code=changes.code(), message=changes.message())
                batch = changes.result()
                if not batch:
                    return ResultCode(code=ResultCode.OK, message="OK")
                messages = await LegacyMessages.from_changes_async(session=session, changes=batch)
            if messages.is_not_ok():
                logger.error(f"Could not build legacy messages. {messages.info()}")
                return ResultCode(code=messages.code(), message=messages.message())
            self._cursor = batch[-1].seq
            for message in fold_bursts(messages=messages.result()):
                await SendToUser.send_to_user(user_id=message.user_id, message=message.message)
            if len(batch) < CHANGES_PER_READ:
                return ResultCode(code=ResultCode.OK, message="OK")


legacy_message_relay = LegacyMessageRelay()
