from datetime import UTC, datetime
from logging import Logger

from sqlalchemy import Result as DBResult
from sqlalchemy import Select, delete
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.sql.dml import Delete

from core.access.corePlaylistAccess import CorePlaylistAccess, NewCorePlaylistEntry
from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.playlist import CorePlaylistRow
from core.access.db.ormModels.playlist_contributor import CorePlaylistContributorRow
from core.access.db.ormModels.playlist_media import CorePlaylistMediaRow
from core.access.db.ormModels.playlist_media_disabled import CorePlaylistMediaDisabledRow
from core.access.db.ormModels.playlist_media_expanded import CorePlaylistMediaExpandedRow
from core.access.db.ormModels.user_library_media import UserLibraryMediaRow
from core.utils.safeAsyncCall import safe_async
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
    ) -> Result[CorePlaylistRow]:
        """Create a Rockit playlist. It exists only in core, because it has no outside
        source to keep an original copy of."""
        created = await CorePlaylistAccess.create_playlist_async(
            session=session,
            provider_id=provider_id,
            provider_url="",
            name=name,
            description=description,
            image_id=image_id,
            owner_id=owner_id,
            owner_name=None,
            is_public=is_public,
        )
        if created.is_not_ok():
            logger.error(f"Failed to create a playlist in core. {created.info()}")
            await session.rollback()
            return Result(code=created.code(), message=created.message())
        playlist = created.result()
        await session.commit()
        await session.refresh(instance=playlist)
        return Result(code=ResultCode.OK, message="OK", result=playlist)

    @staticmethod
    async def get_playlist_by_id_async(
        session: AsyncSession, playlist_id: int
    ) -> Result[CorePlaylistRow]:
        try:
            result: CorePlaylistRow | None = await session.get(
                entity=CorePlaylistRow, ident=playlist_id
            )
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
    ) -> Result[CorePlaylistRow]:
        try:
            stmt: Select[tuple[CorePlaylistRow]] = (
                select(CorePlaylistRow)
                .join(CoreMediaRow, CorePlaylistRow.id == CoreMediaRow.id)
                .where(CoreMediaRow.public_id == public_id)
            )
            result: DBResult[tuple[CorePlaylistRow]] = await session.execute(statement=stmt)
            playlist: CorePlaylistRow | None = result.scalar_one_or_none()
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
    ) -> Result[list[CorePlaylistRow]]:
        """List library playlists, optionally restricting owner-only interactions."""
        stmt = (
            select(CorePlaylistRow)
            .join(UserLibraryMediaRow, UserLibraryMediaRow.media_id == CorePlaylistRow.id)
            .where(UserLibraryMediaRow.user_id == user_id)
            .order_by(UserLibraryMediaRow.date_added.desc(), UserLibraryMediaRow.id.desc())
        )
        if owned_only:
            stmt = stmt.where(CorePlaylistRow.owner_id == user_id)
        rows = await session.execute(statement=stmt)
        return Result(code=ResultCode.OK, message="OK", result=list(rows.scalars().all()))

    @staticmethod
    async def update_playlist_async(
        session: AsyncSession,
        playlist_id: int,
        name: str | None = None,
        description: str | None = None,
        is_public: bool | None = None,
    ) -> Result[CorePlaylistRow]:
        try:
            playlist: CorePlaylistRow | None = await session.get(
                entity=CorePlaylistRow, ident=playlist_id
            )
            if not playlist:
                return Result(code=ResultCode.NOT_FOUND, message="Playlist not found.")
            if name is not None:
                playlist.name = name
            if description is not None:
                playlist.description = description
            if is_public is not None:
                playlist.is_public = is_public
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
            playlist: CorePlaylistRow | None = await session.get(
                entity=CorePlaylistRow, ident=playlist_id
            )
            if not playlist:
                return Result(code=ResultCode.NOT_FOUND, message="Playlist not found.")
            await session.delete(instance=playlist)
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
    ) -> Result[CorePlaylistMediaRow]:
        try:
            added = await CorePlaylistAccess.append_playlist_media_async(
                session=session,
                playlist_id=playlist_id,
                entries=[NewCorePlaylistEntry(media_id=media_id, added_at=datetime.now(UTC))],
            )
            if added.is_not_ok():
                logger.error(f"Failed to add media to a core playlist. {added.info()}")
                await session.rollback()
                return Result(code=added.code(), message=added.message())
            playlist_media = added.result()[0]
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
            playlist_media: CorePlaylistMediaRow | None = await session.get(
                entity=CorePlaylistMediaRow, ident=playlist_media_id
            )
            if not playlist_media:
                return Result(code=ResultCode.NOT_FOUND, message="Playlist media not found.")

            stmt_expanded: Delete[tuple[CorePlaylistMediaExpandedRow]] = delete(
                CorePlaylistMediaExpandedRow
            ).where(CorePlaylistMediaExpandedRow.playlist_media_id == playlist_media_id)
            await session.execute(statement=stmt_expanded)

            stmt_disabled: Delete[tuple[CorePlaylistMediaDisabledRow]] = delete(
                CorePlaylistMediaDisabledRow
            ).where(CorePlaylistMediaDisabledRow.playlist_media_id == playlist_media_id)
            await session.execute(statement=stmt_disabled)

            await session.delete(instance=playlist_media)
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
    ) -> Result[list[CorePlaylistMediaRow]]:
        try:
            stmt: Select[tuple[CorePlaylistMediaRow]] = (
                select(CorePlaylistMediaRow)
                .where(CorePlaylistMediaRow.playlist_id == playlist_id)
                .order_by(CorePlaylistMediaRow.position)
            )
            result: DBResult[tuple[CorePlaylistMediaRow]] = await session.execute(statement=stmt)
            medias: list[CorePlaylistMediaRow] = list(result.scalars().all())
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
    ) -> Result[CorePlaylistMediaRow]:
        try:
            stmt: Select[tuple[CorePlaylistMediaRow]] = select(CorePlaylistMediaRow).where(
                CorePlaylistMediaRow.playlist_id == playlist_id,
                CorePlaylistMediaRow.media_id == media_id,
            )
            result: DBResult[tuple[CorePlaylistMediaRow]] = await session.execute(statement=stmt)
            playlist_media: CorePlaylistMediaRow | None = result.scalar_one_or_none()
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
    ) -> Result[CorePlaylistContributorRow]:
        try:
            contributor = CorePlaylistContributorRow(
                playlist_id=playlist_id, user_id=user_id, role_key=role_key
            )
            session.add(instance=contributor)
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
            stmt: Select[tuple[CorePlaylistContributorRow]] = select(
                CorePlaylistContributorRow
            ).where(
                CorePlaylistContributorRow.playlist_id == playlist_id,
                CorePlaylistContributorRow.user_id == user_id,
            )
            result: DBResult[tuple[CorePlaylistContributorRow]] = await session.execute(
                statement=stmt
            )
            contributor: CorePlaylistContributorRow | None = result.scalar_one_or_none()
            if not contributor:
                return Result(code=ResultCode.NOT_FOUND, message="Contributor not found.")
            await session.delete(instance=contributor)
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
    ) -> Result[list[CorePlaylistContributorRow]]:
        try:
            stmt: Select[tuple[CorePlaylistContributorRow]] = select(
                CorePlaylistContributorRow
            ).where(CorePlaylistContributorRow.playlist_id == playlist_id)
            result: DBResult[tuple[CorePlaylistContributorRow]] = await session.execute(
                statement=stmt
            )
            contributors: list[CorePlaylistContributorRow] = list(result.scalars().all())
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
            stmt: Select[tuple[CorePlaylistContributorRow]] = select(
                CorePlaylistContributorRow
            ).where(
                CorePlaylistContributorRow.playlist_id == playlist_id,
                CorePlaylistContributorRow.user_id == user_id,
            )
            result: DBResult[tuple[CorePlaylistContributorRow]] = await session.execute(
                statement=stmt
            )
            contributor: CorePlaylistContributorRow | None = result.scalar_one_or_none()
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
    ) -> Result[CorePlaylistMediaDisabledRow]:
        try:
            disabled_media = CorePlaylistMediaDisabledRow(
                playlist_media_id=playlist_media_id, user_id=user_id
            )
            session.add(instance=disabled_media)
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
            stmt: Select[tuple[CorePlaylistMediaDisabledRow]] = select(
                CorePlaylistMediaDisabledRow
            ).where(
                CorePlaylistMediaDisabledRow.user_id == user_id,
                CorePlaylistMediaDisabledRow.playlist_media_id == playlist_media_id,
            )
            result: DBResult[tuple[CorePlaylistMediaDisabledRow]] = await session.execute(
                statement=stmt
            )
            disabled_media: CorePlaylistMediaDisabledRow | None = result.scalar_one_or_none()
            if not disabled_media:
                return Result(code=ResultCode.NOT_FOUND, message="Disabled media not found.")
            await session.delete(instance=disabled_media)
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
            stmt: Select[tuple[CorePlaylistMediaExpandedRow]] = (
                select(CorePlaylistMediaExpandedRow)
                .join(
                    CorePlaylistMediaRow,
                    CorePlaylistMediaExpandedRow.playlist_media_id == CorePlaylistMediaRow.id,
                )
                .where(
                    CorePlaylistMediaExpandedRow.user_id == user_id,
                    CorePlaylistMediaRow.playlist_id == playlist_id,
                )
            )
            result: DBResult[tuple[CorePlaylistMediaExpandedRow]] = await session.execute(
                statement=stmt
            )
            rows: list[CorePlaylistMediaExpandedRow] = list(result.scalars().all())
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
            stmt: Select[tuple[CorePlaylistMediaExpandedRow]] = select(
                CorePlaylistMediaExpandedRow
            ).where(
                CorePlaylistMediaExpandedRow.user_id == user_id,
                CorePlaylistMediaExpandedRow.playlist_media_id == playlist_media_id,
            )
            result: DBResult[tuple[CorePlaylistMediaExpandedRow]] = await session.execute(
                statement=stmt
            )
            existing: CorePlaylistMediaExpandedRow | None = result.scalar_one_or_none()

            if existing:
                existing.is_expanded = is_expanded
            else:
                expanded_row = CorePlaylistMediaExpandedRow(
                    playlist_media_id=playlist_media_id,
                    user_id=user_id,
                    is_expanded=is_expanded,
                )
                session.add(instance=expanded_row)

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
            stmt: Select[tuple[CorePlaylistMediaDisabledRow]] = (
                select(CorePlaylistMediaDisabledRow)
                .join(
                    CorePlaylistMediaRow,
                    CorePlaylistMediaRow.id == CorePlaylistMediaDisabledRow.playlist_media_id,
                )
                .where(
                    CorePlaylistMediaDisabledRow.user_id == user_id,
                    CorePlaylistMediaRow.playlist_id == playlist_id,
                )
            )
            result: DBResult[tuple[CorePlaylistMediaDisabledRow]] = await session.execute(
                statement=stmt
            )
            disabled_medias: list[CorePlaylistMediaDisabledRow] = list(result.scalars().all())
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
