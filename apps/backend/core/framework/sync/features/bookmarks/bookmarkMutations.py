"""Bookmark edits clients run through the sync engine.

The handlers write ``core.bookmark``; the change log delivers the resulting
``bookmarks`` rows. The REST routes stay for clients from before the sync engine.
"""

from math import isfinite

from sqlalchemy.ext.asyncio import AsyncSession

from core.enums.bookmarkModeEnum import BookmarkModeEnum
from core.framework.bookmark.bookmark import Bookmark
from core.framework.sync.features.media.playlistMutations import PUBLIC_ID_PATTERN
from core.framework.sync.syncRegistry import sync_mutation
from core.requests.sync.syncMutationArgs import (
    SyncBookmarkAddArgs,
    SyncBookmarkRemoveArgs,
    SyncBookmarkUpdateArgs,
)
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)

# The largest time the server keeps a bookmark at, in seconds (a 32-bit ms value).
MAX_TIMESTAMP_SECONDS = 2_147_483.647
MAX_DESCRIPTION_LENGTH = 500


def _invalid(reason: str) -> Result[bool]:
    logger.warning(f"Rejected bookmark mutation: {reason}")
    return Result(code=ResultCode.VALIDATION_ERROR, message="SYNC_INVALID_ARGUMENTS")


def _valid_timestamp(timestamp: float) -> bool:
    return isfinite(timestamp) and 0 <= timestamp <= MAX_TIMESTAMP_SECONDS


def _valid_description(description: str | None) -> bool:
    return description is None or len(description) <= MAX_DESCRIPTION_LENGTH


async def _owned_async(session: AsyncSession, user_id: int, public_id: str) -> Result[bool]:
    """Whether the user owns the bookmark: OK(False) when none exists, refused when another does."""
    owner = await Bookmark.bookmark_owner_async(session=session, public_id=public_id)
    if owner.code() == ResultCode.NOT_FOUND:
        return Result[bool].ok(False)
    if owner.is_not_ok():
        return Result[bool].from_result(owner)
    if owner.result() != user_id:
        logger.warning("Rejected bookmark mutation: bookmark of another user")
        return Result(code=ResultCode.NOT_FOUND, message="SYNC_BOOKMARK_NOT_FOUND")
    return Result[bool].ok(True)


@sync_mutation(name="bookmark.add", args_model=SyncBookmarkAddArgs)
async def add_bookmark_async(
    session: AsyncSession, user_id: int, args: SyncBookmarkAddArgs
) -> Result[bool]:
    """Add a bookmark under the id the client chose; adding it again changes nothing."""
    if not PUBLIC_ID_PATTERN.fullmatch(args.publicId):
        return _invalid("bad public id")
    if not _valid_timestamp(args.timestamp):
        return _invalid("bad timestamp")
    if not _valid_description(args.description):
        return _invalid("description too long")
    owned = await _owned_async(session=session, user_id=user_id, public_id=args.publicId)
    if owned.is_not_ok() or owned.result():
        return owned if owned.is_not_ok() else Result[bool].ok(True)
    created = await Bookmark.create_bookmark_async(
        session=session,
        user_id=user_id,
        media_public_id=args.mediaPublicId,
        timestamp=args.timestamp,
        mode=BookmarkModeEnum[args.mode],
        description=args.description,
        public_id=args.publicId,
    )
    if created.is_not_ok():
        if created.code() == ResultCode.NOT_FOUND:
            logger.warning("Rejected bookmark.add: media not found")
            return Result(code=ResultCode.NOT_FOUND, message="SYNC_MEDIA_NOT_FOUND")
        logger.error(f"Could not add bookmark. {created.info()}")
        return Result[bool].from_result(created)
    return Result[bool].ok(True)


@sync_mutation(name="bookmark.update", args_model=SyncBookmarkUpdateArgs)
async def update_bookmark_async(
    session: AsyncSession, user_id: int, args: SyncBookmarkUpdateArgs
) -> Result[bool]:
    """Change a bookmark's time, label or mode."""
    if args.timestamp is not None and not _valid_timestamp(args.timestamp):
        return _invalid("bad timestamp")
    if not _valid_description(args.description):
        return _invalid("description too long")
    owned = await _owned_async(session=session, user_id=user_id, public_id=args.publicId)
    if owned.is_not_ok():
        return owned
    if not owned.result():
        logger.warning("Rejected bookmark.update: bookmark not found")
        return Result(code=ResultCode.NOT_FOUND, message="SYNC_BOOKMARK_NOT_FOUND")
    updated = await Bookmark.update_bookmark_async(
        session=session,
        user_id=user_id,
        public_id=args.publicId,
        timestamp=args.timestamp,
        mode=BookmarkModeEnum[args.mode] if args.mode is not None else None,
        description=args.description,
    )
    if updated.is_not_ok():
        logger.error(f"Could not update bookmark. {updated.info()}")
        return Result[bool].from_result(updated)
    return Result[bool].ok(True)


@sync_mutation(name="bookmark.remove", args_model=SyncBookmarkRemoveArgs)
async def remove_bookmark_async(
    session: AsyncSession, user_id: int, args: SyncBookmarkRemoveArgs
) -> Result[bool]:
    """Delete a bookmark; one already gone is accepted."""
    owned = await _owned_async(session=session, user_id=user_id, public_id=args.publicId)
    if owned.is_not_ok() or not owned.result():
        return owned if owned.is_not_ok() else Result[bool].ok(True)
    removed = await Bookmark.delete_bookmark_async(
        session=session, user_id=user_id, public_id=args.publicId
    )
    if removed.is_not_ok():
        logger.error(f"Could not remove bookmark. {removed.info()}")
        return Result[bool].from_result(removed)
    return Result[bool].ok(True)
