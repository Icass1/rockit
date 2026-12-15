"""Sync mutations of Rockit's own playlists, registered with the core sync engine."""

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.corePlaylistAccess import CorePlaylistAccess
from core.access.syncAccess import SyncAccess
from core.framework.media.image import Image
from core.framework.sync.features.media.playlistMutations import (
    PUBLIC_ID_PATTERN,
    validate_playlist_name,
)
from core.framework.sync.syncRegistry import sync_mutation
from core.requests.sync.syncMutationArgs import SyncPlaylistCreateArgs
from default.framework.default import Default
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)

PLAYLIST_PLACEHOLDER_IMAGE = "playlist-placeholder.png"


@sync_mutation(name="playlist.create", args_model=SyncPlaylistCreateArgs)
async def create_playlist_async(
    session: AsyncSession, user_id: int, args: SyncPlaylistCreateArgs
) -> Result[bool]:
    """Create an empty Rockit playlist owned by the user, in their library."""
    name = validate_playlist_name(raw=args.name)
    if name.is_not_ok():
        return Result[bool].from_result(name)
    if not PUBLIC_ID_PATTERN.fullmatch(args.publicId):
        logger.warning("Rejected playlist create: malformed public id")
        return Result(code=ResultCode.VALIDATION_ERROR, message="SYNC_INVALID_PUBLIC_ID")
    taken = await SyncAccess.public_id_exists_async(session=session, public_id=args.publicId)
    if taken.is_not_ok():
        logger.error(f"Could not check the public id. {taken.info()}")
        return Result[bool].from_result(taken)
    if taken.result():
        logger.warning("Rejected playlist create: public id already in use")
        return Result(code=ResultCode.BAD_REQUEST, message="SYNC_PUBLIC_ID_TAKEN")
    provider_id = Default.provider.get_id()
    if provider_id.is_not_ok():
        logger.error(f"Could not get the default provider id. {provider_id.info()}")
        return Result[bool].from_result(provider_id)
    image = await Image.ensure_default_image_async(
        session=session, filename=PLAYLIST_PLACEHOLDER_IMAGE
    )
    if image.is_not_ok():
        logger.error(f"Could not prepare the playlist placeholder. {image.info()}")
        return Result[bool].from_result(image)
    created = await CorePlaylistAccess.create_playlist_async(
        session=session,
        provider_id=provider_id.result(),
        provider_url="",
        name=name.result(),
        description=None,
        image_id=image.result().id,
        owner_id=user_id,
        owner_name=None,
        is_public=True,
        public_id=args.publicId,
    )
    if created.is_not_ok():
        logger.error(f"Could not create playlist. {created.info()}")
        return Result[bool].from_result(created)
    owned = await SyncAccess.add_playlist_owner_async(
        session=session, playlist_id=created.result().id, user_id=user_id
    )
    if owned.is_not_ok():
        logger.error(f"Could not make the user the playlist's owner. {owned.info()}")
        return Result[bool].from_result(owned)
    return owned
