"""Playlist edits clients run through the sync engine.

``playlist.create`` needs Rockit's own provider, so it lives in ``default``.
"""

import re
from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.corePlaylistAccess import CorePlaylistAccess, NewCorePlaylistEntry
from core.access.syncAccess import SyncAccess, SyncPlaylistAccessRecord
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.enums.playlistContributorRoleEnum import PlaylistContributorRoleEnum
from core.framework.sync.syncRegistry import sync_mutation
from core.requests.sync.syncMutationArgs import (
    SyncPlaylistAddContributorArgs,
    SyncPlaylistDeleteArgs,
    SyncPlaylistMediaArgs,
    SyncPlaylistRemoveContributorArgs,
    SyncPlaylistRenameArgs,
    SyncPlaylistReorderArgs,
    SyncPlaylistSetDisabledArgs,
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


async def _owned_playlist_async(session: AsyncSession, user_id: int, public_id: str) -> Result[int]:
    """Return the id of a playlist the user owns; anything else is a rejection."""
    playlist = await _editable_playlist_async(session=session, user_id=user_id, public_id=public_id)
    if playlist.is_not_ok():
        return Result[int].from_result(playlist)
    playlist_id = playlist.result().playlist_id
    owner = await SyncAccess.is_playlist_owner_async(
        session=session, playlist_id=playlist_id, user_id=user_id
    )
    if owner.is_not_ok():
        logger.error(f"Could not read the playlist owner. {owner.info()}")
        return Result[int].from_result(owner)
    if not owner.result():
        logger.warning("Rejected playlist edit: only the owner may do it")
        return Result(code=ResultCode.BAD_REQUEST, message="SYNC_PLAYLIST_OWNER_ONLY")
    return Result[int].ok(playlist_id)


async def _media_ids_async(session: AsyncSession, public_ids: list[str]) -> Result[dict[str, int]]:
    """Resolve media public ids to internal ids; unknown ones are left out."""
    refs = await SyncAccess.media_refs_async(session=session, public_ids=public_ids)
    if refs.is_not_ok():
        logger.error(f"Could not resolve the media. {refs.info()}")
        return Result[dict[str, int]].from_result(refs)
    return Result[dict[str, int]].ok({ref.public_id: ref.id for ref in refs.result()})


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


@sync_mutation(name="playlist.delete", args_model=SyncPlaylistDeleteArgs)
async def delete_playlist_async(
    session: AsyncSession, user_id: int, args: SyncPlaylistDeleteArgs
) -> Result[bool]:
    """Delete a playlist the user owns; deleting one already gone is accepted."""
    access = await SyncAccess.playlist_access_async(
        session=session, public_id=args.publicId, user_id=user_id
    )
    if access.code() == ResultCode.NOT_FOUND:
        return Result[bool].ok(True)
    playlist_id = await _owned_playlist_async(
        session=session, user_id=user_id, public_id=args.publicId
    )
    if playlist_id.is_not_ok():
        return Result[bool].from_result(playlist_id)
    deleted = await SyncAccess.delete_playlist_async(
        session=session, playlist_id=playlist_id.result()
    )
    if deleted.is_not_ok():
        logger.error(f"Could not delete the playlist. {deleted.info()}")
    return deleted


@sync_mutation(name="playlist.reorder", args_model=SyncPlaylistReorderArgs)
async def reorder_playlist_async(
    session: AsyncSession, user_id: int, args: SyncPlaylistReorderArgs
) -> Result[bool]:
    """Move a playlist entry before another entry, or to the end.

    A media that is no longer in the playlist is left alone; a neighbor that is
    gone moves the entry to the end.
    """
    playlist = await _editable_playlist_async(
        session=session, user_id=user_id, public_id=args.playlistPublicId
    )
    if playlist.is_not_ok():
        return Result[bool].from_result(playlist)
    resolved = await _media_ids_async(
        session=session,
        public_ids=[
            public_id
            for public_id in (args.mediaPublicId, args.beforeMediaPublicId)
            if public_id is not None
        ],
    )
    if resolved.is_not_ok():
        return Result[bool].from_result(resolved)
    moved_id = resolved.result().get(args.mediaPublicId)
    before_id = (
        None
        if args.beforeMediaPublicId is None
        else resolved.result().get(args.beforeMediaPublicId)
    )
    entries = await SyncAccess.playlist_entries_async(
        session=session, playlist_id=playlist.result().playlist_id
    )
    if entries.is_not_ok():
        logger.error(f"Could not read the playlist entries. {entries.info()}")
        return Result[bool].from_result(entries)
    rows = entries.result()
    source = next((i for i, row in enumerate(rows) if row[1] == moved_id), None)
    if source is None or before_id == moved_id:
        return Result[bool].ok(True)
    order = rows[:source] + rows[source + 1 :]
    target = next((i for i, row in enumerate(order) if row[1] == before_id), len(order))
    order.insert(target, rows[source])
    # Positions become 0..n-1. Appends keep them that way, so only the entries
    # between the old and new places change; gaps or ties left by older writes
    # are settled once.
    positions = {order[i][0]: i for i in range(len(order)) if order[i][2] != i}
    saved = await SyncAccess.set_entry_positions_async(session=session, positions=positions)
    if saved.is_not_ok():
        logger.error(f"Could not reorder the playlist. {saved.info()}")
    return saved


@sync_mutation(name="playlist.setDisabled", args_model=SyncPlaylistSetDisabledArgs)
async def set_playlist_media_disabled_async(
    session: AsyncSession, user_id: int, args: SyncPlaylistSetDisabledArgs
) -> Result[bool]:
    """Hide a media's entries in a playlist from the user, or show them again.

    The flag is the user's own, so any user who can open the playlist may set it.
    """
    access = await SyncAccess.playlist_access_async(
        session=session, public_id=args.playlistPublicId, user_id=user_id
    )
    if access.code() == ResultCode.NOT_FOUND:
        logger.warning("Rejected playlist entry flag: playlist not found")
        return Result(code=ResultCode.NOT_FOUND, message="SYNC_PLAYLIST_NOT_FOUND")
    if access.is_not_ok():
        logger.error(f"Could not check playlist access. {access.info()}")
        return Result[bool].from_result(access)
    resolved = await _media_ids_async(session=session, public_ids=[args.mediaPublicId])
    if resolved.is_not_ok():
        return Result[bool].from_result(resolved)
    media_id = resolved.result().get(args.mediaPublicId)
    entries = await SyncAccess.playlist_entries_async(
        session=session, playlist_id=access.result().playlist_id
    )
    if entries.is_not_ok():
        logger.error(f"Could not read the playlist entries. {entries.info()}")
        return Result[bool].from_result(entries)
    entry_ids = [row[0] for row in entries.result() if row[1] == media_id]
    saved = await SyncAccess.set_entries_disabled_async(
        session=session, user_id=user_id, entry_ids=entry_ids, disabled=args.disabled
    )
    if saved.is_not_ok():
        logger.error(f"Could not change the playlist entry flag. {saved.info()}")
    return saved


@sync_mutation(name="playlist.addContributor", args_model=SyncPlaylistAddContributorArgs)
async def add_playlist_contributor_async(
    session: AsyncSession, user_id: int, args: SyncPlaylistAddContributorArgs
) -> Result[bool]:
    """Let another user edit or view a playlist the user owns."""
    playlist_id = await _owned_playlist_async(
        session=session, user_id=user_id, public_id=args.playlistPublicId
    )
    if playlist_id.is_not_ok():
        return Result[bool].from_result(playlist_id)
    contributor = await SyncAccess.user_id_async(session=session, public_id=args.userPublicId)
    if contributor.code() == ResultCode.NOT_FOUND:
        logger.warning("Rejected playlist contributor: user not found")
        return Result(code=ResultCode.NOT_FOUND, message="SYNC_USER_NOT_FOUND")
    if contributor.is_not_ok():
        logger.error(f"Could not resolve the contributor. {contributor.info()}")
        return Result[bool].from_result(contributor)
    contributor_id = contributor.result()
    if contributor_id == user_id:
        logger.warning("Rejected playlist contributor: the owner cannot change their own role")
        return Result(code=ResultCode.BAD_REQUEST, message="SYNC_PLAYLIST_OWNER_ROLE")
    saved = await SyncAccess.set_contributor_async(
        session=session,
        playlist_id=playlist_id.result(),
        user_id=contributor_id,
        role_key=PlaylistContributorRoleEnum[args.role].value,
    )
    if saved.is_not_ok():
        logger.error(f"Could not add the contributor. {saved.info()}")
    return saved


@sync_mutation(name="playlist.removeContributor", args_model=SyncPlaylistRemoveContributorArgs)
async def remove_playlist_contributor_async(
    session: AsyncSession, user_id: int, args: SyncPlaylistRemoveContributorArgs
) -> Result[bool]:
    """Take a contributor off a playlist the user owns."""
    playlist_id = await _owned_playlist_async(
        session=session, user_id=user_id, public_id=args.playlistPublicId
    )
    if playlist_id.is_not_ok():
        return Result[bool].from_result(playlist_id)
    contributor = await SyncAccess.user_id_async(session=session, public_id=args.userPublicId)
    if contributor.code() == ResultCode.NOT_FOUND:
        return Result[bool].ok(True)
    if contributor.is_not_ok():
        logger.error(f"Could not resolve the contributor. {contributor.info()}")
        return Result[bool].from_result(contributor)
    contributor_id = contributor.result()
    if contributor_id == user_id:
        logger.warning("Rejected playlist contributor: the owner cannot remove themselves")
        return Result(code=ResultCode.BAD_REQUEST, message="SYNC_PLAYLIST_OWNER_ROLE")
    removed = await SyncAccess.remove_contributor_async(
        session=session, playlist_id=playlist_id.result(), user_id=contributor_id
    )
    if removed.is_not_ok():
        logger.error(f"Could not remove the contributor. {removed.info()}")
    return removed
