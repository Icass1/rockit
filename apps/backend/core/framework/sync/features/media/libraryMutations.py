"""Library edits clients run through the sync engine."""

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.syncAccess import SyncAccess
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.framework.sync.syncRegistry import sync_mutation
from core.requests.sync.syncMutationArgs import SyncLibraryMediaArgs
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)

# Media a library can hold: what the library page lists.
LIBRARY_TYPES: frozenset[int] = frozenset(
    (
        MediaTypeEnum.SONG.value,
        MediaTypeEnum.VIDEO.value,
        MediaTypeEnum.RADIO.value,
        MediaTypeEnum.ALBUM.value,
        MediaTypeEnum.PLAYLIST.value,
    )
)


@sync_mutation(name="library.add", args_model=SyncLibraryMediaArgs)
async def add_library_media_async(
    session: AsyncSession, user_id: int, args: SyncLibraryMediaArgs
) -> Result[bool]:
    """Save a media to the user's library; one already there is left alone."""
    refs = await SyncAccess.media_refs_async(session=session, public_ids=[args.mediaPublicId])
    if refs.is_not_ok():
        logger.error(f"Could not resolve the media. {refs.info()}")
        return Result[bool].from_result(refs)
    media = next(iter(refs.result()), None)
    if media is None or media.media_type_key not in LIBRARY_TYPES:
        logger.warning("Rejected library add: media not found")
        return Result(code=ResultCode.NOT_FOUND, message="SYNC_MEDIA_NOT_FOUND")
    added = await SyncAccess.add_library_media_async(
        session=session, user_id=user_id, media_id=media.id
    )
    if added.is_not_ok():
        logger.error(f"Could not add the media to the library. {added.info()}")
    return added


@sync_mutation(name="library.remove", args_model=SyncLibraryMediaArgs)
async def remove_library_media_async(
    session: AsyncSession, user_id: int, args: SyncLibraryMediaArgs
) -> Result[bool]:
    """Take a media out of the user's library; one not there is accepted."""
    refs = await SyncAccess.media_refs_async(session=session, public_ids=[args.mediaPublicId])
    if refs.is_not_ok():
        logger.error(f"Could not resolve the media. {refs.info()}")
        return Result[bool].from_result(refs)
    media = next(iter(refs.result()), None)
    if media is None:
        return Result[bool].ok(True)
    removed = await SyncAccess.remove_library_media_async(
        session=session, user_id=user_id, media_id=media.id
    )
    if removed.is_not_ok():
        logger.error(f"Could not remove the media from the library. {removed.info()}")
    return removed
