from typing import cast

from sqlalchemy import Result as DBResult
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import Select

from core.access.db.ormModels.image import ImageRow
from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.storageObject import StorageObjectRow
from core.access.db.ormModels.user_media_listen_interval import UserMediaListenIntervalRow
from core.access.mediaFiles import MediaFiles
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.utils.createId import create_id
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class MediaAccess:
    @staticmethod
    @safe_async
    async def create_media_async(
        session: AsyncSession,
        provider_id: int,
        media_type: MediaTypeEnum,
        provider_url: str,
        is_explicit: bool | None = None,
        explicit_source: str | None = None,
        public_id: str | None = None,
    ) -> Result[CoreMediaRow]:
        """Create the core identity of a media. The typed core row and the provider row
        both reuse its id. ``public_id`` is generated unless the caller chose one."""
        media = CoreMediaRow(
            public_id=public_id or create_id(32),
            provider_id=provider_id,
            media_type_key=media_type.value,
            provider_url=provider_url,
            is_explicit=is_explicit,
            explicit_source=explicit_source,
        )
        session.add(media)
        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=media)

    @staticmethod
    @safe_async
    async def get_info_storage_async(
        session: AsyncSession, public_id: str
    ) -> Result[list[StorageObjectRow]]:
        """Resolve a song's or video's stored file from core."""
        files = MediaFiles.files()
        rows = await session.execute(
            select(CoreMediaRow.id, StorageObjectRow)
            .outerjoin(files, files.c.id == CoreMediaRow.id)
            .outerjoin(StorageObjectRow, StorageObjectRow.key == files.c.path)
            .where(
                CoreMediaRow.public_id == public_id,
                CoreMediaRow.media_type_key.in_(
                    [MediaTypeEnum.SONG.value, MediaTypeEnum.VIDEO.value]
                ),
            )
        )
        row = rows.one_or_none()
        if row is None:
            logger.warning("Media information requested for a missing song or video")
            return Result(code=ResultCode.NOT_FOUND, message="Media not found")
        return Result(code=ResultCode.OK, message="OK", result=[row[1]] if row[1] else [])

    @staticmethod
    async def get_listening_intervals_async(
        session: AsyncSession, user_id: int, public_id: str
    ) -> Result[list[tuple[int, int]]]:
        """Read only this user's intervals for a public media ID."""
        try:
            statement = (
                select(
                    UserMediaListenIntervalRow.time_ms_start, UserMediaListenIntervalRow.time_ms_end
                )
                .join(CoreMediaRow, CoreMediaRow.id == UserMediaListenIntervalRow.media_id)
                .where(
                    CoreMediaRow.public_id == public_id,
                    UserMediaListenIntervalRow.user_id == user_id,
                )
            )
            rows = await session.execute(statement=statement)
            return Result(
                code=ResultCode.OK, message="OK", result=[(row[0], row[1]) for row in rows]
            )
        except Exception as error:
            logger.error(f"Error reading listening intervals: {error}")
            return Result(code=ResultCode.GENERAL_ERROR, message="Could not read listening history")

    @staticmethod
    async def get_medias_from_public_ids_async(
        session: AsyncSession,
        public_ids: list[str],
        media_type_keys: list[MediaTypeEnum] | None,
    ) -> Result[list[CoreMediaRow]]:
        """Get CoreMediaRow entries by public_ids and optional media_type."""

        try:
            if media_type_keys is not None:
                where_stmt = and_(
                    CoreMediaRow.public_id.in_(public_ids),
                    CoreMediaRow.media_type_key.in_(
                        media_type_key.value for media_type_key in media_type_keys
                    ),
                )
            else:
                where_stmt = CoreMediaRow.public_id.in_(public_ids)

            stmt: Select[tuple[CoreMediaRow]] = select(CoreMediaRow).where(where_stmt)
            result: DBResult[tuple[CoreMediaRow]] = await session.execute(stmt)
            rows: list[CoreMediaRow] = cast(list[CoreMediaRow], result.scalars().all())

            if not rows:
                return Result(
                    code=ResultCode.NOT_FOUND,
                    message=(
                        f"Media not found for public ids: {public_ids} with media type "
                        f"key {media_type_keys}"
                    ),
                )

            return Result(code=ResultCode.OK, message="OK", result=rows)

        except Exception as e:
            logger.error(f"Error getting media: {e}")
            return Result(code=ResultCode.GENERAL_ERROR, message="Error getting media")

    @staticmethod
    async def get_media_from_public_id_async(
        session: AsyncSession,
        public_id: str,
        media_type_keys: list[MediaTypeEnum] | None,
    ) -> Result[CoreMediaRow]:
        a_result_media: Result[
            list[CoreMediaRow]
        ] = await MediaAccess.get_medias_from_public_ids_async(
            session=session, public_ids=[public_id], media_type_keys=media_type_keys
        )

        if a_result_media.is_not_ok():
            logger.error(
                f"Error getting medias from public id {public_id} with media "
                f"type {media_type_keys}."
            )
            return Result(code=a_result_media.code(), message=a_result_media.message())

        if len(a_result_media.result()) != 1:
            logger.error(
                f"get_medias_from_public_ids_async returned "
                f"{len(a_result_media.result())} rows instead of 1."
            )
            return Result(
                code=ResultCode.NOT_FOUND,
                message=(
                    f"get_medias_from_public_ids_async returned "
                    f"{len(a_result_media.result())} rows instead of 1."
                ),
            )

        return Result(code=ResultCode.OK, message="OK", result=a_result_media.result()[0])

    @staticmethod
    async def get_media_from_id_async(
        session: AsyncSession,
        id: int,
    ) -> Result[CoreMediaRow]:
        """Get a CoreMediaRow by id."""

        try:
            stmt: Select[tuple[CoreMediaRow]] = select(CoreMediaRow).where(CoreMediaRow.id == id)
            result: DBResult[tuple[CoreMediaRow]] = await session.execute(stmt)
            row: CoreMediaRow | None = result.scalar_one_or_none()

            if row is None:
                return Result(code=ResultCode.NOT_FOUND, message="Media not found")

            return Result(code=ResultCode.OK, message="OK", result=row)

        except Exception as e:
            logger.error(f"Error getting media: {e}")
            return Result(code=ResultCode.GENERAL_ERROR, message="Error getting media")

    @staticmethod
    async def get_medias_from_ids_async(
        session: AsyncSession,
        ids: list[int],
    ) -> Result[list[CoreMediaRow]]:
        """Get CoreMediaRow entries by internal IDs."""

        try:
            stmt: Select[tuple[CoreMediaRow]] = select(CoreMediaRow).where(CoreMediaRow.id.in_(ids))
            result: DBResult[tuple[CoreMediaRow]] = await session.execute(stmt)
            rows: list[CoreMediaRow] = cast(list[CoreMediaRow], result.scalars().all())

            if not rows:
                return Result(
                    code=ResultCode.NOT_FOUND,
                    message=f"Media not found for ids: {ids}",
                )

            return Result(code=ResultCode.OK, message="OK", result=rows)

        except Exception as e:
            logger.error(f"Error getting media by ids: {e}")
            return Result(code=ResultCode.GENERAL_ERROR, message="Error getting media")

    @staticmethod
    async def get_image_from_public_id_async(
        session: AsyncSession,
        public_id: str,
    ) -> Result[ImageRow]:
        """Get an ImageRow by public_id."""

        try:
            stmt: Select[tuple[ImageRow]] = select(ImageRow).where(ImageRow.public_id == public_id)
            result: DBResult[tuple[ImageRow]] = await session.execute(stmt)
            row: ImageRow | None = result.scalar_one_or_none()

            if row is None:
                return Result(code=ResultCode.NOT_FOUND, message="Image not found")

            return Result(code=ResultCode.OK, message="OK", result=row)

        except Exception as e:
            logger.error(f"Error getting image: {e}")
            return Result(code=ResultCode.GENERAL_ERROR, message="Error getting image")

    @staticmethod
    async def get_image_from_id_async(
        session: AsyncSession,
        id: int,
    ) -> Result[ImageRow]:
        """Get an ImageRow by id."""

        try:
            stmt: Select[tuple[ImageRow]] = select(ImageRow).where(ImageRow.id == id)
            result: DBResult[tuple[ImageRow]] = await session.execute(stmt)
            row: ImageRow | None = result.scalar_one_or_none()

            if row is None:
                return Result(code=ResultCode.NOT_FOUND, message="Image not found")

            return Result(code=ResultCode.OK, message="OK", result=row)

        except Exception as e:
            logger.error(f"Error getting image: {e}")
            return Result(code=ResultCode.GENERAL_ERROR, message="Error getting image")
