"""Named mutations clients run through the sync engine.

A mutation only writes core tables. It never builds a reply: the change-log
triggers record what it wrote, and every connected client of every affected user
receives it like any other change. Register new mutations with ``sync_mutation``.
Mutations that need a concrete provider live in that provider's package, which
registers them on import (``playlist.create`` is in ``default``).
"""

import re
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from pydantic import BaseModel, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.corePlaylistAccess import CorePlaylistAccess, NewCorePlaylistEntry
from core.access.syncAccess import SyncAccess, SyncPlaylistAccessRecord
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.requests.sync.syncMutationArgs import (
    SyncPlaylistMediaArgs,
    SyncPlaylistRenameArgs,
)
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)

PLAYLIST_NAME_MAX_LENGTH = 200
# Same shape as the ids ``create_id`` makes, so client-made ids look like any other.
PUBLIC_ID_PATTERN = re.compile(r"[A-Za-z0-9]{32}")
# Media a playlist can hold.
PLAYLIST_CHILD_TYPES: frozenset[int] = frozenset(
    (
        MediaTypeEnum.SONG.value,
        MediaTypeEnum.VIDEO.value,
        MediaTypeEnum.RADIO.value,
        MediaTypeEnum.ALBUM.value,
        MediaTypeEnum.PLAYLIST.value,
    )
)


@dataclass(frozen=True)
class _Mutation:
    args_model: type[BaseModel]
    handler: Callable[[AsyncSession, int, Any], Awaitable[Result[bool]]]


_MUTATIONS: dict[str, _Mutation] = {}


def sync_mutation[A: BaseModel](
    name: str, args_model: type[A]
) -> Callable[
    [Callable[[AsyncSession, int, A], Awaitable[Result[bool]]]],
    Callable[[AsyncSession, int, A], Awaitable[Result[bool]]],
]:
    """Register a mutation handler under a name clients send."""

    def decorator(
        handler: Callable[[AsyncSession, int, A], Awaitable[Result[bool]]],
    ) -> Callable[[AsyncSession, int, A], Awaitable[Result[bool]]]:
        _MUTATIONS[name] = _Mutation(args_model=args_model, handler=handler)
        return handler

    return decorator


class SyncMutations:
    @staticmethod
    async def run_async(
        session: AsyncSession, user_id: int, mutation_id: str, name: str, args: dict[str, Any]
    ) -> Result[bool]:
        """Validate and run a mutation once; a non-OK result means it was rejected.

        The id is claimed in the mutation's own transaction, so a client resending
        an accepted mutation gets OK without running it twice.
        """
        claimed = await SyncAccess.claim_mutation_async(
            session=session, mutation_id=mutation_id, user_id=user_id
        )
        if claimed.is_not_ok():
            logger.error(f"Could not record sync mutation {name}. {claimed.info()}")
            return Result[bool].from_result(claimed)
        if not claimed.result():
            logger.info(f"Sync mutation {name} already applied; not running it again")
            return Result[bool].ok(True)
        mutation = _MUTATIONS.get(name)
        if mutation is None:
            logger.warning(f"Unknown sync mutation {name}")
            return Result(code=ResultCode.NOT_IMPLEMENTED, message="SYNC_UNKNOWN_MUTATION")
        try:
            parsed = mutation.args_model.model_validate(args)
        except ValidationError as e:
            logger.warning(f"Invalid arguments for sync mutation {name}. ({e})")
            return Result(code=ResultCode.VALIDATION_ERROR, message="SYNC_INVALID_ARGUMENTS")
        return await mutation.handler(session, user_id, parsed)


def validate_playlist_name(raw: str) -> Result[str]:
    """Trim and check a playlist name."""
    name = raw.strip()
    if not name:
        logger.warning("Rejected playlist name: empty")
        return Result(code=ResultCode.VALIDATION_ERROR, message="SYNC_PLAYLIST_NAME_REQUIRED")
    if len(name) > PLAYLIST_NAME_MAX_LENGTH:
        logger.warning("Rejected playlist name: too long")
        return Result(code=ResultCode.VALIDATION_ERROR, message="SYNC_PLAYLIST_NAME_TOO_LONG")
    return Result[str].ok(name)


async def _editable_playlist_async(
    session: AsyncSession, user_id: int, public_id: str
) -> Result[SyncPlaylistAccessRecord]:
    """Return a playlist the user owns or edits; anything else is a rejection."""
    access = await SyncAccess.playlist_access_async(
        session=session, public_id=public_id, user_id=user_id
    )
    if access.code() == ResultCode.NOT_FOUND:
        logger.warning("Rejected playlist edit: playlist not found")
        return Result(code=ResultCode.NOT_FOUND, message="SYNC_PLAYLIST_NOT_FOUND")
    if access.is_not_ok():
        logger.error(f"Could not check playlist access. {access.info()}")
        return Result[SyncPlaylistAccessRecord].from_result(access)
    if not access.result().can_edit:
        logger.warning("Rejected playlist edit: user cannot edit the playlist")
        return Result(code=ResultCode.BAD_REQUEST, message="SYNC_PLAYLIST_FORBIDDEN")
    return access


@sync_mutation(name="playlist.rename", args_model=SyncPlaylistRenameArgs)
async def rename_playlist_async(
    session: AsyncSession, user_id: int, args: SyncPlaylistRenameArgs
) -> Result[bool]:
    """Rename a playlist the user owns or edits."""
    name = validate_playlist_name(raw=args.name)
    if name.is_not_ok():
        return Result[bool].from_result(name)
    playlist = await _editable_playlist_async(
        session=session, user_id=user_id, public_id=args.publicId
    )
    if playlist.is_not_ok():
        return Result[bool].from_result(playlist)
    renamed = await SyncAccess.rename_playlist_async(
        session=session, playlist_id=playlist.result().playlist_id, name=name.result()
    )
    if renamed.is_not_ok():
        logger.error(f"Could not rename playlist. {renamed.info()}")
        return Result[bool].from_result(renamed)
    return renamed


@sync_mutation(name="playlist.addMedia", args_model=SyncPlaylistMediaArgs)
async def add_playlist_media_async(
    session: AsyncSession, user_id: int, args: SyncPlaylistMediaArgs
) -> Result[bool]:
    """Append a media to a playlist the user edits; a media already in it is left alone."""
    if args.mediaPublicId == args.playlistPublicId:
        logger.warning("Rejected playlist add: a playlist cannot hold itself")
        return Result(code=ResultCode.BAD_REQUEST, message="SYNC_PLAYLIST_SELF_REFERENCE")
    playlist = await _editable_playlist_async(
        session=session, user_id=user_id, public_id=args.playlistPublicId
    )
    if playlist.is_not_ok():
        return Result[bool].from_result(playlist)
    refs = await SyncAccess.media_refs_async(session=session, public_ids=[args.mediaPublicId])
    if refs.is_not_ok():
        logger.error(f"Could not resolve the media. {refs.info()}")
        return Result[bool].from_result(refs)
    media = next(iter(refs.result()), None)
    if media is None or media.media_type_key not in PLAYLIST_CHILD_TYPES:
        logger.warning("Rejected playlist add: media not found")
        return Result(code=ResultCode.NOT_FOUND, message="SYNC_MEDIA_NOT_FOUND")
    playlist_id = playlist.result().playlist_id
    present = await SyncAccess.playlist_has_media_async(
        session=session, playlist_id=playlist_id, media_id=media.id
    )
    if present.is_not_ok():
        logger.error(f"Could not read the playlist. {present.info()}")
        return Result[bool].from_result(present)
    if present.result():
        return Result[bool].ok(True)
    added = await CorePlaylistAccess.append_playlist_media_async(
        session=session,
        playlist_id=playlist_id,
        entries=[NewCorePlaylistEntry(media_id=media.id, added_at=datetime.now(UTC))],
    )
    if added.is_not_ok():
        logger.error(f"Could not add the media to the playlist. {added.info()}")
        return Result[bool].from_result(added)
    return Result[bool].ok(True)


@sync_mutation(name="playlist.removeMedia", args_model=SyncPlaylistMediaArgs)
async def remove_playlist_media_async(
    session: AsyncSession, user_id: int, args: SyncPlaylistMediaArgs
) -> Result[bool]:
    """Remove every entry of a media from a playlist the user edits."""
    playlist = await _editable_playlist_async(
        session=session, user_id=user_id, public_id=args.playlistPublicId
    )
    if playlist.is_not_ok():
        return Result[bool].from_result(playlist)
    refs = await SyncAccess.media_refs_async(session=session, public_ids=[args.mediaPublicId])
    if refs.is_not_ok():
        logger.error(f"Could not resolve the media. {refs.info()}")
        return Result[bool].from_result(refs)
    media = next(iter(refs.result()), None)
    if media is None:
        # Already gone everywhere, so it is not in the playlist either.
        return Result[bool].ok(True)
    removed = await SyncAccess.remove_playlist_media_async(
        session=session, playlist_id=playlist.result().playlist_id, media_id=media.id
    )
    if removed.is_not_ok():
        logger.error(f"Could not remove the media from the playlist. {removed.info()}")
        return Result[bool].from_result(removed)
    return Result[bool].ok(True)
