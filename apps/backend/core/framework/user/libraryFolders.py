from secrets import token_urlsafe

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.user_library_folder import UserLibraryFolderRow
from core.access.friend.friendAccess import FriendAccess
from core.access.libraryFolderAccess import LibraryFolderAccess
from core.framework.contentRating import ContentRatings
from core.framework.media.mediaBatch import MediaBatch
from core.responses.friend.sharedMediasResponse import SharedMediasResponse
from core.responses.libraryFolderLinkResponse import LibraryFolderLinkResponse
from core.responses.libraryFolderResponse import LibraryFolderResponse
from core.responses.sharedFolderResponse import SharedFolderResponse
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)

MAX_FOLDERS = 500


def _response(
    folder: UserLibraryFolderRow, folders: dict[int, UserLibraryFolderRow]
) -> LibraryFolderResponse:
    parent = folders.get(folder.parent_id) if folder.parent_id is not None else None
    return LibraryFolderResponse(
        publicId=folder.public_id,
        name=folder.name,
        parentPublicId=parent.public_id if parent else None,
        color=folder.color,
    )


class LibraryFolders:
    @staticmethod
    async def set_link_async(
        session: AsyncSession, user_id: int, public_id: str, enabled: bool
    ) -> Result[LibraryFolderLinkResponse]:
        locked = await LibraryFolders._lock_async(session=session, user_id=user_id)
        if locked.is_not_ok():
            return Result[LibraryFolderLinkResponse].from_result(locked)
        found = LibraryFolders._find(locked.result(), public_id)
        if found.is_not_ok():
            return Result[LibraryFolderLinkResponse].from_result(found)
        folder = found.result()
        token = (folder.share_token or token_urlsafe(32)) if enabled else None
        saved = await LibraryFolderAccess.set_link_async(session, folder, token)
        if saved.is_not_ok():
            logger.error("Cannot save library folder link")
            return Result[LibraryFolderLinkResponse].from_result(saved)
        return Result[LibraryFolderLinkResponse].ok(LibraryFolderLinkResponse(token=token))

    @staticmethod
    async def shared_async(
        session: AsyncSession, user_id: int, token: str
    ) -> Result[SharedFolderResponse]:
        found = await LibraryFolderAccess.linked_folder_async(session, token)
        if found.is_not_ok():
            return Result[SharedFolderResponse].from_result(found)
        folder = found.result()
        if folder.user_id != user_id:
            allowed = await FriendAccess.are_friends_async(session, user_id, folder.user_id)
            if allowed.is_not_ok():
                return Result[SharedFolderResponse].from_result(allowed)
            if not allowed.result():
                logger.warning("Denied access to a shared folder")
                return Result(code=ResultCode.NOT_FOUND, message="Folder unavailable")
        ids = await LibraryFolderAccess.shared_contents_async(session, token, folder.user_id)
        if ids.is_not_ok():
            return Result[SharedFolderResponse].from_result(ids)
        medias = await MediaBatch.hydrate_async(session, user_id, ids.result())
        if medias.is_not_ok():
            return Result[SharedFolderResponse].from_result(medias)
        return await ContentRatings.enrich_async(
            session=session,
            response=SharedFolderResponse(
                name=folder.name,
                color=folder.color,
                contents=SharedMediasResponse(medias=medias.result()),
            ),
        )

    @staticmethod
    async def get_folders_async(
        session: AsyncSession, user_id: int
    ) -> Result[list[LibraryFolderResponse]]:
        """Get every folder of the user's library."""
        result = await LibraryFolderAccess.get_folders_async(session=session, user_id=user_id)
        if result.is_not_ok():
            logger.error("Cannot read library folders: %s", result.info())
            return Result[list[LibraryFolderResponse]].from_result(result=result)
        folders = {folder.id: folder for folder in result.result()}
        return Result[list[LibraryFolderResponse]].ok(
            result=[_response(folder=folder, folders=folders) for folder in folders.values()]
        )

    @staticmethod
    async def create_folder_async(
        session: AsyncSession,
        user_id: int,
        name: str,
        parent_public_id: str | None,
        color: str | None,
    ) -> Result[LibraryFolderResponse]:
        locked = await LibraryFolders._lock_async(session=session, user_id=user_id)
        if locked.is_not_ok():
            return Result[LibraryFolderResponse].from_result(result=locked)
        folders = locked.result()
        if len(folders) >= MAX_FOLDERS:
            logger.warning("User %s reached the library folder limit", user_id)
            return Result(code=ResultCode.BAD_REQUEST, message="Too many library folders")
        parent_id: int | None = None
        if parent_public_id is not None:
            parent = LibraryFolders._find(folders=folders, public_id=parent_public_id)
            if parent.is_not_ok():
                return Result[LibraryFolderResponse].from_result(result=parent)
            parent_id = parent.result().id
        created = await LibraryFolderAccess.create_folder_async(
            session=session, user_id=user_id, name=name, parent_id=parent_id, color=color
        )
        if created.is_not_ok():
            logger.error("Cannot create library folder: %s", created.info())
            return Result[LibraryFolderResponse].from_result(result=created)
        return Result[LibraryFolderResponse].ok(
            result=_response(folder=created.result(), folders=folders)
        )

    @staticmethod
    async def update_folder_async(
        session: AsyncSession,
        user_id: int,
        public_id: str,
        name: str,
        parent_public_id: str | None,
        color: str | None,
    ) -> Result[LibraryFolderResponse]:
        """Rename, recolour or move a folder. It can't go inside itself or its subfolders."""
        locked = await LibraryFolders._lock_async(session=session, user_id=user_id)
        if locked.is_not_ok():
            return Result[LibraryFolderResponse].from_result(result=locked)
        folders = locked.result()
        found = LibraryFolders._find(folders=folders, public_id=public_id)
        if found.is_not_ok():
            return Result[LibraryFolderResponse].from_result(result=found)
        folder = found.result()
        parent_id: int | None = None
        if parent_public_id is not None:
            parent = LibraryFolders._find(folders=folders, public_id=parent_public_id)
            if parent.is_not_ok():
                return Result[LibraryFolderResponse].from_result(result=parent)
            parent_id = parent.result().id
        ancestor = parent_id
        while ancestor is not None:
            if ancestor == folder.id:
                logger.warning("Rejected a library folder placed inside itself")
                return Result(
                    code=ResultCode.BAD_REQUEST, message="A folder cannot be inside itself"
                )
            ancestor = folders[ancestor].parent_id
        updated = await LibraryFolderAccess.update_folder_async(
            session=session, folder=folder, name=name, parent_id=parent_id, color=color
        )
        if updated.is_not_ok():
            logger.error("Cannot update library folder: %s", updated.info())
            return Result[LibraryFolderResponse].from_result(result=updated)
        return Result[LibraryFolderResponse].ok(
            result=_response(folder=updated.result(), folders=folders)
        )

    @staticmethod
    async def delete_folder_async(
        session: AsyncSession, user_id: int, public_id: str, dissolve: bool = False
    ) -> Result[bool]:
        """Only release a non-empty folder when explicitly requested."""
        locked = await LibraryFolders._lock_async(session=session, user_id=user_id)
        if locked.is_not_ok():
            return Result[bool].from_result(result=locked)
        folders = locked.result()
        found = LibraryFolders._find(folders=folders, public_id=public_id)
        if found.is_not_ok():
            return Result[bool].from_result(result=found)
        folder = found.result()
        has_media = await LibraryFolderAccess.has_media_async(session=session, folder_id=folder.id)
        if has_media.is_not_ok():
            logger.error("Cannot check library folder contents: %s", has_media.info())
            return has_media
        if not dissolve and (
            has_media.result() or any(item.parent_id == folder.id for item in folders.values())
        ):
            logger.warning("Rejected deleting a library folder that is not empty")
            return Result(code=ResultCode.ALREADY_EXISTS, message="Library folder is not empty")
        deleted = await LibraryFolderAccess.delete_folder_async(session=session, folder=folder)
        if deleted.is_not_ok():
            logger.error("Cannot delete library folder: %s", deleted.info())
        return deleted

    @staticmethod
    async def move_media_async(
        session: AsyncSession, user_id: int, media_public_id: str, folder_public_id: str | None
    ) -> Result[bool]:
        return await LibraryFolders.move_selection_async(
            session, user_id, [media_public_id], folder_public_id
        )

    @staticmethod
    async def move_selection_async(
        session: AsyncSession,
        user_id: int,
        media_public_ids: list[str],
        folder_public_id: str | None,
    ) -> Result[bool]:
        locked = await LibraryFolders._lock_async(session=session, user_id=user_id)
        if locked.is_not_ok():
            return Result[bool].from_result(result=locked)
        folder_id: int | None = None
        if folder_public_id is not None:
            folder = LibraryFolders._find(folders=locked.result(), public_id=folder_public_id)
            if folder.is_not_ok():
                return Result[bool].from_result(result=folder)
            folder_id = folder.result().id
        moved = await LibraryFolderAccess.move_selection_async(
            session=session,
            user_id=user_id,
            public_ids=list(dict.fromkeys(media_public_ids)),
            folder_id=folder_id,
        )
        if moved.is_not_ok():
            logger.error("Cannot move library media: %s", moved.info())
        return moved

    @staticmethod
    async def _lock_async(
        session: AsyncSession, user_id: int
    ) -> Result[dict[int, UserLibraryFolderRow]]:
        """Lock the user's folders for a change and read them, by id."""
        locked = await LibraryFolderAccess.lock_folders_async(session=session, user_id=user_id)
        if locked.is_not_ok():
            logger.error("Cannot lock library folders: %s", locked.info())
            return Result[dict[int, UserLibraryFolderRow]].from_result(result=locked)
        folders = await LibraryFolderAccess.get_folders_async(session=session, user_id=user_id)
        if folders.is_not_ok():
            logger.error("Cannot read library folders: %s", folders.info())
            return Result[dict[int, UserLibraryFolderRow]].from_result(result=folders)
        return Result[dict[int, UserLibraryFolderRow]].ok(
            result={folder.id: folder for folder in folders.result()}
        )

    @staticmethod
    def _find(
        folders: dict[int, UserLibraryFolderRow], public_id: str
    ) -> Result[UserLibraryFolderRow]:
        folder = next((item for item in folders.values() if item.public_id == public_id), None)
        if folder is None:
            logger.warning("Library folder not found")
            return Result(code=ResultCode.NOT_FOUND, message="Library folder not found")
        return Result[UserLibraryFolderRow].ok(result=folder)
