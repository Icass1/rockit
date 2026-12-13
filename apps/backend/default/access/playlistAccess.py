from logging import Logger

from sqlalchemy import Result as DBResult
from sqlalchemy import Select, delete
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.sql.dml import Delete

from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.user_library_media import UserLibraryMediaRow
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.utils.createId import create_id
from core.utils.safeAsyncCall import safe_async
from default.access.coreMediaAccess import CoreMediaAccess
from default.access.db.ormModels.playlist import PlaylistRow
from default.access.db.ormModels.playlist_contributor import (
    PlaylistContributorRow,
)
from default.access.db.ormModels.playlist_media import PlaylistMediaRow
from default.access.db.ormModels.user_disabled_playlist_media import (
    UserDisabledPlaylistMediaRow,
)
from default.access.db.ormModels.user_playlist_media_expanded import (
    UserPlaylistMediaExpandedRow,
)
from logger import getLogger
from result import Result, ResultCode

logger: Logger = getLogger(__name__)


class PlaylistAccess:
    @staticmethod
    @safe_async
    async def create_playlist_async(
        session: AsyncSession,
        name: str,
        owner_id: int,
        provider_id: int,
        image_id: int,
        description: str | None = None,
        is_public: bool = True,
    ) -> Result[PlaylistRow]:
        """Create a playlist referencing a prepared persistent image."""

        core_media: CoreMediaRow = CoreMediaRow(
            public_id=create_id(32),
            provider_id=provider_id,
            media_type_key=MediaTypeEnum.PLAYLIST.value,
        )
        session.add(instance=core_media)
        await session.flush()
        await session.refresh(instance=core_media)

        playlist: PlaylistRow = PlaylistRow(
            id=core_media.id,
            name=name,
            image_id=image_id,
            owner_id=owner_id,
            description=description,
            is_public=is_public,
        )
        session.add(instance=playlist)
        core_update = await CoreMediaAccess.update_async(session=session, media_ids=[playlist.id])
        if core_update.is_not_ok():
            logger.error("Cannot update core media: %s", core_update.info())
            return Result(code=core_update.code(), message=core_update.message())
        await session.commit()
        await session.refresh(instance=playlist)
        return Result(code=ResultCode.OK, message="OK", result=playlist)

    @staticmethod
    async def get_playlist_by_id_async(
        session: AsyncSession, playlist_id: int
    ) -> Result[PlaylistRow]:
        try:
            result: PlaylistRow | None = await session.get(entity=PlaylistRow, ident=playlist_id)
            if not result:
                logger.error(f"Playlist with {playlist_id} not found.")
                return Result(
                    code=ResultCode.NOT_FOUND,
                    message=f"Playlist {playlist_id} not found.",
                )
            return Result(code=ResultCode.OK, message="OK", result=result)
        except Exception as e:
            logger.error(f"Error in get_playlist_by_id_async: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to get playlist: {e}",
            )

    @staticmethod
    async def get_playlist_by_public_id_async(
        session: AsyncSession, public_id: str
    ) -> Result[PlaylistRow]:
        try:
            stmt: Select[tuple[PlaylistRow]] = (
                select(PlaylistRow)
                .join(CoreMediaRow, PlaylistRow.id == CoreMediaRow.id)
                .where(CoreMediaRow.public_id == public_id)
            )
            result: DBResult[tuple[PlaylistRow]] = await session.execute(statement=stmt)
            playlist: PlaylistRow | None = result.scalar_one_or_none()
            if not playlist:
                return Result(code=ResultCode.NOT_FOUND, message="Playlist not found.")
            return Result(code=ResultCode.OK, message="OK", result=playlist)
        except Exception as e:
            logger.error(f"Error in get_playlist_by_public_id_async: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to get playlist: {e}",
            )

    @staticmethod
    @safe_async
    async def get_user_playlists_async(
        session: AsyncSession, user_id: int, owned_only: bool = False
    ) -> Result[list[PlaylistRow]]:
        """List library playlists, optionally restricting owner-only interactions."""
        stmt = (
            select(PlaylistRow)
            .join(UserLibraryMediaRow, UserLibraryMediaRow.media_id == PlaylistRow.id)
            .where(UserLibraryMediaRow.user_id == user_id)
            .order_by(UserLibraryMediaRow.date_added.desc(), UserLibraryMediaRow.id.desc())
        )
        if owned_only:
            stmt = stmt.where(PlaylistRow.owner_id == user_id)
        rows = await session.execute(statement=stmt)
        return Result(code=ResultCode.OK, message="OK", result=list(rows.scalars().all()))

    @staticmethod
    async def update_playlist_async(
        session: AsyncSession,
        playlist_id: int,
        name: str | None = None,
        description: str | None = None,
        is_public: bool | None = None,
    ) -> Result[PlaylistRow]:
        try:
            playlist: PlaylistRow | None = await session.get(entity=PlaylistRow, ident=playlist_id)
            if not playlist:
                return Result(code=ResultCode.NOT_FOUND, message="Playlist not found.")
            if name is not None:
                playlist.name = name
            if description is not None:
                playlist.description = description
            if is_public is not None:
                playlist.is_public = is_public
            core_update = await CoreMediaAccess.update_async(
                session=session, media_ids=[playlist_id]
            )
            if core_update.is_not_ok():
                logger.error("Cannot update core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
            await session.commit()
            await session.refresh(instance=playlist)
            return Result(code=ResultCode.OK, message="OK", result=playlist)
        except Exception as e:
            logger.error(f"Error in update_playlist_async: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to update playlist: {e}",
            )

    @staticmethod
    async def delete_playlist_async(session: AsyncSession, playlist_id: int) -> Result[bool]:
        try:
            playlist: PlaylistRow | None = await session.get(entity=PlaylistRow, ident=playlist_id)
            if not playlist:
                return Result(code=ResultCode.NOT_FOUND, message="Playlist not found.")
            entry_ids = select(PlaylistMediaRow.id).where(
                PlaylistMediaRow.playlist_id == playlist_id
            )
            await session.execute(
                delete(UserDisabledPlaylistMediaRow).where(
                    UserDisabledPlaylistMediaRow.playlist_media_id.in_(entry_ids)
                )
            )
            await session.execute(
                delete(UserPlaylistMediaExpandedRow).where(
                    UserPlaylistMediaExpandedRow.playlist_id == playlist_id
                )
            )
            await session.execute(
                delete(PlaylistContributorRow).where(
                    PlaylistContributorRow.playlist_id == playlist_id
                )
            )
            await session.execute(
                delete(PlaylistMediaRow).where(PlaylistMediaRow.playlist_id == playlist_id)
            )
            await session.execute(delete(PlaylistRow).where(PlaylistRow.id == playlist_id))
            core_update = await CoreMediaAccess.update_async(
                session=session, media_ids=[playlist_id]
            )
            if core_update.is_not_ok():
                logger.error("Cannot update core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
            await session.commit()
            return Result(code=ResultCode.OK, message="OK", result=True)
        except Exception as e:
            logger.error(f"Error in delete_playlist_async: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to delete playlist: {e}",
            )

    @staticmethod
    async def add_media_to_playlist_async(
        session: AsyncSession,
        playlist_id: int,
        media_id: int,
    ) -> Result[PlaylistMediaRow]:
        try:
            stmt: Select[tuple[PlaylistMediaRow]] = (
                select(PlaylistMediaRow)
                .where(PlaylistMediaRow.playlist_id == playlist_id)
                .order_by(PlaylistMediaRow.position.desc())
                .limit(1)
            )
            result: DBResult[tuple[PlaylistMediaRow]] = await session.execute(statement=stmt)
            last_media: PlaylistMediaRow | None = result.scalar_one_or_none()
            next_position: int = (last_media.position + 1) if last_media else 0

            playlist_media = PlaylistMediaRow(
                playlist_id=playlist_id,
                position=next_position,
                media_id=media_id,
            )
            session.add(instance=playlist_media)
            core_update = await CoreMediaAccess.update_async(
                session=session, media_ids=[playlist_id]
            )
            if core_update.is_not_ok():
                logger.error("Cannot update core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
            await session.commit()
            await session.refresh(instance=playlist_media)
            return Result(code=ResultCode.OK, message="OK", result=playlist_media)
        except Exception as e:
            logger.error(f"Error in add_media_to_playlist_async: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to add media to playlist: {e}",
            )

    @staticmethod
    async def remove_media_from_playlist_async(
        session: AsyncSession, playlist_media_id: int
    ) -> Result[bool]:
        try:
            playlist_media: PlaylistMediaRow | None = await session.get(
                entity=PlaylistMediaRow, ident=playlist_media_id
            )
            if not playlist_media:
                return Result(code=ResultCode.NOT_FOUND, message="Playlist media not found.")

            stmt_expanded: Delete[tuple[UserPlaylistMediaExpandedRow]] = delete(
                UserPlaylistMediaExpandedRow
            ).where(UserPlaylistMediaExpandedRow.playlist_media_id == playlist_media_id)
            await session.execute(statement=stmt_expanded)

            stmt_disabled: Delete[tuple[UserDisabledPlaylistMediaRow]] = delete(
                UserDisabledPlaylistMediaRow
            ).where(UserDisabledPlaylistMediaRow.playlist_media_id == playlist_media_id)
            await session.execute(statement=stmt_disabled)

            await session.delete(instance=playlist_media)
            core_update = await CoreMediaAccess.update_async(
                session=session, media_ids=[playlist_media.playlist_id]
            )
            if core_update.is_not_ok():
                logger.error("Cannot update core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
            await session.commit()
            return Result(code=ResultCode.OK, message="OK", result=True)
        except Exception as e:
            logger.error(f"Error in remove_media_from_playlist_async: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to remove media from playlist: {e}",
            )

    @staticmethod
    async def get_playlist_medias_async(
        session: AsyncSession, playlist_id: int
    ) -> Result[list[PlaylistMediaRow]]:
        try:
            stmt: Select[tuple[PlaylistMediaRow]] = (
                select(PlaylistMediaRow)
                .where(PlaylistMediaRow.playlist_id == playlist_id)
                .order_by(PlaylistMediaRow.position)
            )
            result: DBResult[tuple[PlaylistMediaRow]] = await session.execute(statement=stmt)
            medias: list[PlaylistMediaRow] = list(result.scalars().all())
            return Result(code=ResultCode.OK, message="OK", result=medias)
        except Exception as e:
            logger.error(f"Error in get_playlist_medias_async: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to get playlist medias: {e}",
            )

    @staticmethod
    async def get_playlist_media_by_media_id_async(
        session: AsyncSession, playlist_id: int, media_id: int
    ) -> Result[PlaylistMediaRow]:
        try:
            stmt: Select[tuple[PlaylistMediaRow]] = select(PlaylistMediaRow).where(
                PlaylistMediaRow.playlist_id == playlist_id,
                PlaylistMediaRow.media_id == media_id,
            )
            result: DBResult[tuple[PlaylistMediaRow]] = await session.execute(statement=stmt)
            playlist_media: PlaylistMediaRow | None = result.scalar_one_or_none()
            if not playlist_media:
                return Result(
                    code=ResultCode.NOT_FOUND,
                    message="Playlist media not found.",
                )
            return Result(code=ResultCode.OK, message="OK", result=playlist_media)
        except Exception as e:
            logger.error(f"Error in get_playlist_media_by_media_id_async: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to get playlist media: {e}",
            )

    @staticmethod
    async def add_contributor_async(
        session: AsyncSession, playlist_id: int, user_id: int, role_key: int
    ) -> Result[PlaylistContributorRow]:
        try:
            contributor = PlaylistContributorRow(
                playlist_id=playlist_id, user_id=user_id, role_key=role_key
            )
            session.add(instance=contributor)
            core_update = await CoreMediaAccess.update_async(
                session=session, media_ids=[playlist_id]
            )
            if core_update.is_not_ok():
                logger.error("Cannot update core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
            await session.commit()
            await session.refresh(instance=contributor)
            return Result(code=ResultCode.OK, message="OK", result=contributor)
        except Exception as e:
            logger.error(f"Error in add_contributor_async: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to add contributor: {e}",
            )

    @staticmethod
    async def remove_contributor_async(
        session: AsyncSession, playlist_id: int, user_id: int
    ) -> Result[bool]:
        try:
            stmt: Select[tuple[PlaylistContributorRow]] = select(PlaylistContributorRow).where(
                PlaylistContributorRow.playlist_id == playlist_id,
                PlaylistContributorRow.user_id == user_id,
            )
            result: DBResult[tuple[PlaylistContributorRow]] = await session.execute(statement=stmt)
            contributor: PlaylistContributorRow | None = result.scalar_one_or_none()
            if not contributor:
                return Result(code=ResultCode.NOT_FOUND, message="Contributor not found.")
            await session.delete(instance=contributor)
            core_update = await CoreMediaAccess.update_async(
                session=session, media_ids=[playlist_id]
            )
            if core_update.is_not_ok():
                logger.error("Cannot update core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
            await session.commit()
            return Result(code=ResultCode.OK, message="OK", result=True)
        except Exception as e:
            logger.error(f"Error in remove_contributor_async: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to remove contributor: {e}",
            )

    @staticmethod
    async def get_contributors_async(
        session: AsyncSession, playlist_id: int
    ) -> Result[list[PlaylistContributorRow]]:
        try:
            stmt: Select[tuple[PlaylistContributorRow]] = select(PlaylistContributorRow).where(
                PlaylistContributorRow.playlist_id == playlist_id
            )
            result: DBResult[tuple[PlaylistContributorRow]] = await session.execute(statement=stmt)
            contributors: list[PlaylistContributorRow] = list(result.scalars().all())
            return Result(code=ResultCode.OK, message="OK", result=contributors)
        except Exception as e:
            logger.error(f"Error in get_contributors_async: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to get contributors: {e}",
            )

    @staticmethod
    async def get_user_role_in_playlist_async(
        session: AsyncSession, playlist_id: int, user_id: int
    ) -> Result[int]:
        try:
            stmt: Select[tuple[PlaylistContributorRow]] = select(PlaylistContributorRow).where(
                PlaylistContributorRow.playlist_id == playlist_id,
                PlaylistContributorRow.user_id == user_id,
            )
            result: DBResult[tuple[PlaylistContributorRow]] = await session.execute(statement=stmt)
            contributor: PlaylistContributorRow | None = result.scalar_one_or_none()
            if not contributor:
                return Result(code=ResultCode.NOT_FOUND, message="User is not a contributor.")
            return Result(code=ResultCode.OK, message="OK", result=contributor.role_key)
        except Exception as e:
            logger.error(f"Error in get_user_role_in_playlist_async: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to get user role: {e}",
            )

    @staticmethod
    async def disable_media_for_user_async(
        session: AsyncSession, user_id: int, playlist_media_id: int
    ) -> Result[UserDisabledPlaylistMediaRow]:
        try:
            disabled_media = UserDisabledPlaylistMediaRow(
                user_id=user_id, playlist_media_id=playlist_media_id
            )
            session.add(instance=disabled_media)
            parent_id = await session.scalar(
                select(PlaylistMediaRow.playlist_id).where(PlaylistMediaRow.id == playlist_media_id)
            )
            if parent_id is None:
                logger.error("Playlist entry disappeared during core update")
                return Result(code=ResultCode.NOT_FOUND, message="Playlist entry not found")
            core_update = await CoreMediaAccess.update_async(session=session, media_ids=[parent_id])
            if core_update.is_not_ok():
                logger.error("Cannot update core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
            await session.commit()
            await session.refresh(instance=disabled_media)
            return Result(code=ResultCode.OK, message="OK", result=disabled_media)
        except Exception as e:
            logger.error(f"Error in disable_media_for_user_async: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to disable media for user: {e}",
            )

    @staticmethod
    async def enable_media_for_user_async(
        session: AsyncSession, user_id: int, playlist_media_id: int
    ) -> Result[bool]:
        try:
            stmt: Select[tuple[UserDisabledPlaylistMediaRow]] = select(
                UserDisabledPlaylistMediaRow
            ).where(
                UserDisabledPlaylistMediaRow.user_id == user_id,
                UserDisabledPlaylistMediaRow.playlist_media_id == playlist_media_id,
            )
            result: DBResult[tuple[UserDisabledPlaylistMediaRow]] = await session.execute(
                statement=stmt
            )
            disabled_media: UserDisabledPlaylistMediaRow | None = result.scalar_one_or_none()
            if not disabled_media:
                return Result(code=ResultCode.NOT_FOUND, message="Disabled media not found.")
            await session.delete(instance=disabled_media)
            parent_id = await session.scalar(
                select(PlaylistMediaRow.playlist_id).where(PlaylistMediaRow.id == playlist_media_id)
            )
            if parent_id is None:
                logger.error("Playlist entry disappeared during core update")
                return Result(code=ResultCode.NOT_FOUND, message="Playlist entry not found")
            core_update = await CoreMediaAccess.update_async(session=session, media_ids=[parent_id])
            if core_update.is_not_ok():
                logger.error("Cannot update core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
            await session.commit()
            return Result(code=ResultCode.OK, message="OK", result=True)
        except Exception as e:
            logger.error(f"Error in enable_media_for_user_async: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to enable media for user: {e}",
            )

    @staticmethod
    async def get_user_media_expanded_map_async(
        session: AsyncSession, user_id: int, playlist_id: int
    ) -> Result[dict[int, bool]]:
        try:
            stmt: Select[tuple[UserPlaylistMediaExpandedRow]] = (
                select(UserPlaylistMediaExpandedRow)
                .join(
                    PlaylistMediaRow,
                    UserPlaylistMediaExpandedRow.playlist_media_id == PlaylistMediaRow.id,
                )
                .where(
                    UserPlaylistMediaExpandedRow.user_id == user_id,
                    PlaylistMediaRow.playlist_id == playlist_id,
                )
            )
            result: DBResult[tuple[UserPlaylistMediaExpandedRow]] = await session.execute(
                statement=stmt
            )
            rows: list[UserPlaylistMediaExpandedRow] = list(result.scalars().all())
            expanded_map: dict[int, bool] = {r.playlist_media_id: r.is_expanded for r in rows}
            return Result(code=ResultCode.OK, message="OK", result=expanded_map)
        except Exception as e:
            logger.error(f"Error in get_user_media_expanded_map_async: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to get expanded medias: {e}",
            )

    @staticmethod
    async def set_user_media_expanded_async(
        session: AsyncSession,
        user_id: int,
        playlist_id: int,
        playlist_media_id: int,
        is_expanded: bool,
    ) -> Result[bool]:
        try:
            stmt: Select[tuple[UserPlaylistMediaExpandedRow]] = select(
                UserPlaylistMediaExpandedRow
            ).where(
                UserPlaylistMediaExpandedRow.user_id == user_id,
                UserPlaylistMediaExpandedRow.playlist_media_id == playlist_media_id,
            )
            result: DBResult[tuple[UserPlaylistMediaExpandedRow]] = await session.execute(
                statement=stmt
            )
            existing: UserPlaylistMediaExpandedRow | None = result.scalar_one_or_none()

            if existing:
                existing.is_expanded = is_expanded
            else:
                expanded_row = UserPlaylistMediaExpandedRow(
                    user_id=user_id,
                    playlist_id=playlist_id,
                    playlist_media_id=playlist_media_id,
                    is_expanded=is_expanded,
                )
                session.add(instance=expanded_row)

            core_update = await CoreMediaAccess.update_async(
                session=session, media_ids=[playlist_id]
            )
            if core_update.is_not_ok():
                logger.error("Cannot update core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
            await session.commit()
            return Result(code=ResultCode.OK, message="OK", result=True)
        except Exception as e:
            logger.error(f"Error in set_user_media_expanded_async: {e}", exc_info=True)
            await session.rollback()
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to set expanded state: {e}",
            )

    @staticmethod
    async def get_user_disabled_medias_async(
        session: AsyncSession, user_id: int, playlist_id: int
    ) -> Result[list[int]]:
        try:
            stmt: Select[tuple[UserDisabledPlaylistMediaRow]] = (
                select(UserDisabledPlaylistMediaRow)
                .join(PlaylistMediaRow)
                .where(
                    UserDisabledPlaylistMediaRow.user_id == user_id,
                    PlaylistMediaRow.playlist_id == playlist_id,
                )
            )
            result: DBResult[tuple[UserDisabledPlaylistMediaRow]] = await session.execute(
                statement=stmt
            )
            disabled_medias: list[UserDisabledPlaylistMediaRow] = list(result.scalars().all())
            return Result(
                code=ResultCode.OK,
                message="OK",
                result=[dm.playlist_media_id for dm in disabled_medias],
            )
        except Exception as e:
            logger.error(f"Error in get_user_disabled_medias_async: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to get disabled medias: {e}",
            )
