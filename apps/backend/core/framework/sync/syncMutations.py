"""Named mutations clients run through the sync engine.

A mutation only writes core tables. It never builds a reply: the change-log
triggers record what it wrote, and every connected client of every affected user
receives it like any other change. Register new mutations with ``sync_mutation``.
"""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.syncAccess import SyncAccess
from core.requests.sync.syncMutationArgs import SyncPlaylistRenameArgs
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)

PLAYLIST_NAME_MAX_LENGTH = 200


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


@sync_mutation(name="playlist.rename", args_model=SyncPlaylistRenameArgs)
async def rename_playlist_async(
    session: AsyncSession, user_id: int, args: SyncPlaylistRenameArgs
) -> Result[bool]:
    """Rename a playlist the user owns or edits."""
    name = args.name.strip()
    if not name:
        logger.warning("Rejected playlist rename: empty name")
        return Result(code=ResultCode.VALIDATION_ERROR, message="SYNC_PLAYLIST_NAME_REQUIRED")
    if len(name) > PLAYLIST_NAME_MAX_LENGTH:
        logger.warning("Rejected playlist rename: name too long")
        return Result(code=ResultCode.VALIDATION_ERROR, message="SYNC_PLAYLIST_NAME_TOO_LONG")
    access = await SyncAccess.playlist_access_async(
        session=session, public_id=args.publicId, user_id=user_id
    )
    if access.code() == ResultCode.NOT_FOUND:
        logger.warning("Rejected playlist rename: playlist not found")
        return Result(code=ResultCode.NOT_FOUND, message="SYNC_PLAYLIST_NOT_FOUND")
    if access.is_not_ok():
        logger.error(f"Could not check playlist access. {access.info()}")
        return Result[bool].from_result(access)
    playlist = access.result()
    if not playlist.can_edit:
        logger.warning("Rejected playlist rename: user cannot edit the playlist")
        return Result(code=ResultCode.BAD_REQUEST, message="SYNC_PLAYLIST_FORBIDDEN")
    renamed = await SyncAccess.rename_playlist_async(
        session=session, playlist_id=playlist.playlist_id, name=name
    )
    if renamed.is_not_ok():
        logger.error(f"Could not rename playlist. {renamed.info()}")
        return Result[bool].from_result(renamed)
    return renamed
