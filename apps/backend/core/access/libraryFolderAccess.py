from sqlalchemy import delete, exists, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.user import UserRow
from core.access.db.ormModels.user_library_folder import UserLibraryFolderRow
from core.access.db.ormModels.user_library_folder_media import UserLibraryFolderMediaRow
from core.access.db.ormModels.user_library_media import UserLibraryMediaRow
from core.utils.createId import create_id
from core.utils.safeAsyncCall import safe_async
from result import Result, ResultCode


class LibraryFolderAccess:
    @staticmethod
    @safe_async
    async def set_link_async(
        session: AsyncSession, folder: UserLibraryFolderRow, token: str | None
    ) -> Result[bool]:
        folder.share_token = token
        await session.commit()
        return Result[bool].ok(True)

    @staticmethod
    @safe_async
    async def linked_folder_async(
        session: AsyncSession, token: str
    ) -> Result[UserLibraryFolderRow]:
        folder = await session.scalar(
            select(UserLibraryFolderRow).where(UserLibraryFolderRow.share_token == token)
        )
        if folder is None:
            return Result(code=ResultCode.NOT_FOUND, message="Folder unavailable")
        return Result[UserLibraryFolderRow].ok(folder)

    @staticmethod
    @safe_async
    async def shared_contents_async(
        session: AsyncSession, token: str, user_id: int
    ) -> Result[dict[str, int]]:
        """Only descend from a still-active link. Never expose parent or sibling folders."""
        rows = await session.execute(
            text("""
            WITH RECURSIVE tree(id) AS (
                SELECT id FROM core.user_library_folder
                WHERE user_id = :owner AND share_token = :token
                UNION
                SELECT f.id FROM core.user_library_folder f
                JOIN tree t ON t.id = f.parent_id WHERE f.user_id = :owner
            )
            SELECT m.public_id, m.media_type_key FROM tree t
            JOIN core.user_library_folder_media l ON l.folder_id = t.id
            JOIN core.media m ON m.id = l.media_id
            WHERE l.user_id = :owner ORDER BY l.id
        """),
            {"token": token, "owner": user_id},
        )
        return Result[dict[str, int]].ok({r.public_id: r.media_type_key for r in rows})

    @staticmethod
    @safe_async
    async def lock_folders_async(session: AsyncSession, user_id: int) -> Result[bool]:
        """Make the user's folder changes run one at a time until the transaction ends."""
        locked = await session.scalar(
            select(UserRow.id).where(UserRow.id == user_id).with_for_update(key_share=True)
        )
        if locked is None:
            return Result(code=ResultCode.NOT_FOUND, message="User not found")
        return Result[bool].ok(result=True)

    @staticmethod
    @safe_async
    async def get_folders_async(
        session: AsyncSession, user_id: int
    ) -> Result[list[UserLibraryFolderRow]]:
        """Get the user's folders, oldest first."""
        rows = await session.scalars(
            select(UserLibraryFolderRow)
            .where(UserLibraryFolderRow.user_id == user_id)
            .order_by(UserLibraryFolderRow.id)
            .execution_options(populate_existing=True)
        )
        return Result[list[UserLibraryFolderRow]].ok(result=list(rows))

    @staticmethod
    @safe_async
    async def get_media_folders_async(
        session: AsyncSession, user_id: int
    ) -> Result[dict[int, str]]:
        """Get the folder public id of each library media that is in one, by media id."""
        rows = await session.execute(
            select(UserLibraryFolderMediaRow.media_id, UserLibraryFolderRow.public_id)
            .join(
                UserLibraryFolderRow,
                UserLibraryFolderRow.id == UserLibraryFolderMediaRow.folder_id,
            )
            .where(UserLibraryFolderMediaRow.user_id == user_id)
        )
        return Result[dict[int, str]].ok(
            result={media_id: public_id for media_id, public_id in rows}
        )

    @staticmethod
    @safe_async
    async def create_folder_async(
        session: AsyncSession, user_id: int, name: str, parent_id: int | None, color: str | None
    ) -> Result[UserLibraryFolderRow]:
        folder = UserLibraryFolderRow(
            public_id=create_id(32), user_id=user_id, name=name, parent_id=parent_id, color=color
        )
        session.add(folder)
        await session.commit()
        return Result[UserLibraryFolderRow].ok(result=folder)

    @staticmethod
    @safe_async
    async def update_folder_async(
        session: AsyncSession,
        folder: UserLibraryFolderRow,
        name: str,
        parent_id: int | None,
        color: str | None,
    ) -> Result[UserLibraryFolderRow]:
        folder.name = name
        folder.parent_id = parent_id
        folder.color = color
        await session.commit()
        return Result[UserLibraryFolderRow].ok(result=folder)

    @staticmethod
    @safe_async
    async def has_media_async(session: AsyncSession, folder_id: int) -> Result[bool]:
        found = await session.scalar(
            select(exists().where(UserLibraryFolderMediaRow.folder_id == folder_id))
        )
        return Result[bool].ok(result=bool(found))

    @staticmethod
    @safe_async
    async def delete_folder_async(
        session: AsyncSession, folder: UserLibraryFolderRow
    ) -> Result[bool]:
        # Promote only direct children. Descendants stay in their own subfolders.
        await session.execute(
            update(UserLibraryFolderRow)
            .where(
                UserLibraryFolderRow.user_id == folder.user_id,
                UserLibraryFolderRow.parent_id == folder.id,
            )
            .values(parent_id=folder.parent_id)
        )
        links = UserLibraryFolderMediaRow
        owned = (links.user_id == folder.user_id, links.folder_id == folder.id)
        if folder.parent_id is None:
            await session.execute(delete(links).where(*owned))
        else:
            await session.execute(update(links).where(*owned).values(folder_id=folder.parent_id))
        await session.delete(instance=folder)
        await session.commit()
        return Result[bool].ok(result=True)

    @staticmethod
    @safe_async
    async def move_selection_async(
        session: AsyncSession, user_id: int, public_ids: list[str], folder_id: int | None
    ) -> Result[bool]:
        ids = list(
            await session.scalars(
                select(UserLibraryMediaRow.media_id)
                .join(CoreMediaRow, CoreMediaRow.id == UserLibraryMediaRow.media_id)
                .where(
                    UserLibraryMediaRow.user_id == user_id, CoreMediaRow.public_id.in_(public_ids)
                )
            )
        )
        if len(ids) != len(public_ids):
            return Result(code=ResultCode.NOT_FOUND, message="Media not found in user library")
        if folder_id is None:
            await session.execute(
                delete(UserLibraryFolderMediaRow).where(
                    UserLibraryFolderMediaRow.user_id == user_id,
                    UserLibraryFolderMediaRow.media_id.in_(ids),
                )
            )
        else:
            await session.execute(
                insert(UserLibraryFolderMediaRow)
                .values(
                    [
                        dict(user_id=user_id, media_id=media_id, folder_id=folder_id)
                        for media_id in ids
                    ]
                )
                .on_conflict_do_update(
                    constraint="uq_user_library_folder_media", set_={"folder_id": folder_id}
                )
            )
        await session.commit()
        return Result[bool].ok(result=True)
