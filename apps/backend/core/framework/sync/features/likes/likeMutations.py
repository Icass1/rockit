"""Like and unlike media through the sync engine."""

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.syncAccess import SyncAccess
from core.framework.sync.features.media.mediaRows import PLAYABLE_TYPES
from core.framework.sync.syncRegistry import sync_mutation
from core.requests.sync.syncMutationArgs import SyncLikeMediaArgs
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)

# One like-all on a large album stays one statement; more is not a user action.
MAX_LIKES_PER_MUTATION = 5000


@sync_mutation(name="like.add", args_model=SyncLikeMediaArgs)
async def add_likes_async(
    session: AsyncSession, user_id: int, args: SyncLikeMediaArgs
) -> Result[bool]:
    """Like songs, videos or stations; those already liked keep their date.

    Rejected when none of them exists, so a like of an unknown media is dropped on
    the client rather than left there.
    """
    if len(args.mediaPublicIds) > MAX_LIKES_PER_MUTATION:
        logger.warning(f"Rejected like.add of {len(args.mediaPublicIds)} media")
        return Result(code=ResultCode.VALIDATION_ERROR, message="SYNC_INVALID_ARGUMENTS")
    refs = await SyncAccess.media_refs_async(session=session, public_ids=args.mediaPublicIds)
    if refs.is_not_ok():
        logger.error(f"Could not resolve the media to like. {refs.info()}")
        return Result[bool].from_result(refs)
    media_ids = [ref.id for ref in refs.result() if ref.media_type_key in PLAYABLE_TYPES]
    if not media_ids:
        logger.warning("Rejected like.add: media not found")
        return Result(code=ResultCode.NOT_FOUND, message="SYNC_MEDIA_NOT_FOUND")
    added = await SyncAccess.add_likes_async(session=session, user_id=user_id, media_ids=media_ids)
    if added.is_not_ok():
        logger.error(f"Could not like media. {added.info()}")
    return added


@sync_mutation(name="like.remove", args_model=SyncLikeMediaArgs)
async def remove_likes_async(
    session: AsyncSession, user_id: int, args: SyncLikeMediaArgs
) -> Result[bool]:
    """Stop liking media; media not liked, or not found, are accepted."""
    if len(args.mediaPublicIds) > MAX_LIKES_PER_MUTATION:
        logger.warning(f"Rejected like.remove of {len(args.mediaPublicIds)} media")
        return Result(code=ResultCode.VALIDATION_ERROR, message="SYNC_INVALID_ARGUMENTS")
    refs = await SyncAccess.media_refs_async(session=session, public_ids=args.mediaPublicIds)
    if refs.is_not_ok():
        logger.error(f"Could not resolve the media to unlike. {refs.info()}")
        return Result[bool].from_result(refs)
    removed = await SyncAccess.remove_likes_async(
        session=session, user_id=user_id, media_ids=[ref.id for ref in refs.result()]
    )
    if removed.is_not_ok():
        logger.error(f"Could not unlike media. {removed.info()}")
    return removed
