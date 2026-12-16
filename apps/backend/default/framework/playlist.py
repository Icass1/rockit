from logging import Logger

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.playlist import CorePlaylistRow
from core.access.db.ormModels.playlist_contributor import CorePlaylistContributorRow
from core.access.db.ormModels.playlist_media import CorePlaylistMediaRow
from core.access.mediaAccess import MediaAccess
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.enums.playlistContributorRoleEnum import PlaylistContributorRoleEnum
from core.framework.media.image import Image
from core.framework.websocket.sendToUser import SendToUser
from core.responses.basePlaylistWithMediasResponse import (
    BasePlaylistWithMediasResponse,
)
from core.responses.mediaAddedToPlaylistMessage import (
    MediaAddedToPlaylistMessage,
)
from default.access.playlistAccess import PlaylistAccess
from default.framework.default import Default
from default.framework.models.playlist import (
    MediaInfoModel,
    PlaylistContributorModel,
    PlaylistMediaAddModel,
    PlaylistMediaModel,
    PlaylistWithDetailsModel,
)
from logger import getLogger
from result import Result, ResultCode

logger: Logger = getLogger(__name__)


async def _playlist_image_url_async(playlist: CorePlaylistRow) -> Result[str]:
    """Rockit playlists always receive an image when they are created."""
    if playlist.image is None:
        logger.error(f"Playlist {playlist.id} has no image.")
        return Result(code=ResultCode.NOT_FOUND, message="Playlist image not found.")
    return await Image.get_internal_image_url_async(playlist.image)


class Playlist:
    @staticmethod
    async def get_paged_response_async(
        session: AsyncSession,
        public_id: str,
        user_id: int,
        offset: int = 0,
        limit: int = 100,
        query: str = "",
    ) -> Result[BasePlaylistWithMediasResponse]:
        """Return a bounded default playlist response without expanding children."""
        from core.framework.media.collection import Collection

        result = await Collection.page_async(
            session=session,
            public_id=public_id,
            user_id=user_id,
            offset=offset,
            limit=limit,
            query=query,
        )
        if result.is_not_ok():
            logger.error(f"Error loading playlist page. {result.info()}")
            return Result(code=result.code(), message=result.message())
        page = result.result()
        if (
            not isinstance(page.collection, BasePlaylistWithMediasResponse)
            or page.collection.provider != Default.provider_name
        ):
            logger.warning("Requested default playlist not found")
            return Result(code=ResultCode.NOT_FOUND, message="Playlist not found")
        return Result(
            code=ResultCode.OK,
            message="OK",
            result=page.collection.model_copy(
                update=dict(
                    medias=page.items,
                    offset=offset,
                    limit=limit,
                    total=page.total,
                    hasMore=page.hasMore,
                )
            ),
        )

    @staticmethod
    async def _get_media_info(session: AsyncSession, media_id: int) -> Result[MediaInfoModel]:
        try:
            a_result = await MediaAccess.get_media_from_id_async(session=session, id=media_id)
            if a_result.is_not_ok():
                return Result(code=a_result.code(), message=a_result.message())

            media = a_result.result()
            media_type = MediaTypeEnum(media.media_type_key)

            return Result(
                code=ResultCode.OK,
                message="OK",
                result=MediaInfoModel(
                    media_type=media_type,
                    media_id=media.public_id,
                    provider_id=media.provider_id,
                ),
            )
        except Exception as e:
            logger.error(f"Error getting media info: {e}", exc_info=True)
            return Result(code=ResultCode.GENERAL_ERROR, message=str(e))

    @staticmethod
    async def get_playlist_async(
        session: AsyncSession,
        playlist_public_id: str,
        user_id: int | None = None,
        include_medias: bool = True,
    ) -> Result[PlaylistWithDetailsModel]:
        a_result_playlist: Result[
            CorePlaylistRow
        ] = await PlaylistAccess.get_playlist_by_public_id_async(
            session=session, public_id=playlist_public_id
        )
        if a_result_playlist.is_not_ok():
            logger.error(f"Error getting playlist. {a_result_playlist.info()}")
            return Result(
                code=a_result_playlist.code(),
                message=a_result_playlist.message(),
            )

        playlist: CorePlaylistRow = a_result_playlist.result()

        if not playlist.is_public and user_id:
            a_result_role: Result[int] = await PlaylistAccess.get_user_role_in_playlist_async(
                session=session, playlist_id=playlist.id, user_id=user_id
            )
            if a_result_role.is_not_ok():
                return Result(code=ResultCode.NOT_FOUND, message="Playlist not found.")

        a_result_medias: Result[list[CorePlaylistMediaRow]] = (
            await PlaylistAccess.get_playlist_medias_async(session=session, playlist_id=playlist.id)
            if include_medias
            else Result(code=ResultCode.OK, message="OK", result=[])
        )
        if a_result_medias.is_not_ok():
            logger.error(f"Error getting playlist medias. {a_result_medias.info()}")
            return Result(
                code=a_result_medias.code(),
                message=a_result_medias.message(),
            )

        medias: list[CorePlaylistMediaRow] = a_result_medias.result()
        disabled_media_ids: list[int] = []
        if user_id:
            a_result_disabled: Result[
                list[int]
            ] = await PlaylistAccess.get_user_disabled_medias_async(
                session=session, user_id=user_id, playlist_id=playlist.id
            )
            if a_result_disabled.is_ok():
                disabled_media_ids = a_result_disabled.result()

        a_result_media_rows = (
            await MediaAccess.get_medias_from_ids_async(
                session=session, ids=[m.media_id for m in medias]
            )
            if medias
            else Result(code=ResultCode.OK, message="OK", result=[])
        )
        if a_result_media_rows.is_not_ok():
            logger.error(f"Error getting playlist media metadata. {a_result_media_rows.info()}")
            return Result(code=a_result_media_rows.code(), message=a_result_media_rows.message())
        media_rows = {row.id: row for row in a_result_media_rows.result()}
        disabled_ids = set(disabled_media_ids)
        visible_medias: list[PlaylistMediaModel] = [
            PlaylistMediaModel(
                id=membership.id,
                position=membership.position,
                media_type=MediaTypeEnum(media_rows[membership.media_id].media_type_key),
                media_id=media_rows[membership.media_id].public_id,
                provider_id=media_rows[membership.media_id].provider_id,
            )
            for membership in medias
            if membership.id not in disabled_ids and membership.media_id in media_rows
        ]

        a_result_contributors: Result[
            list[CorePlaylistContributorRow]
        ] = await PlaylistAccess.get_contributors_async(session=session, playlist_id=playlist.id)
        contributors: list[PlaylistContributorModel] = []
        if a_result_contributors.is_ok():
            for c in a_result_contributors.result():
                contributors.append(
                    PlaylistContributorModel(
                        user_id=c.user_id,
                        role_key=c.role_key,
                    )
                )

        result_image_url: Result[str] = await _playlist_image_url_async(playlist=playlist)
        if result_image_url.is_not_ok():
            return Result[PlaylistWithDetailsModel].from_result(result_image_url)

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=PlaylistWithDetailsModel(
                id=playlist.id,
                public_id=playlist.media.public_id,
                name=playlist.name,
                description=playlist.description,
                image_url=result_image_url.result(),
                is_public=playlist.is_public,
                owner_id=playlist.owner_id,
                date_added=playlist.media.date_added,
                date_updated=playlist.media.date_updated,
                medias=visible_medias,
                contributors=contributors,
            ),
        )

    @staticmethod
    async def add_media_to_playlist_async(
        session: AsyncSession,
        playlist_public_id: str,
        user_id: int,
        media_public_id: str,
    ) -> Result[PlaylistMediaAddModel]:
        a_result_playlist: Result[
            CorePlaylistRow
        ] = await PlaylistAccess.get_playlist_by_public_id_async(
            session=session, public_id=playlist_public_id
        )
        if a_result_playlist.is_not_ok():
            return Result(
                code=ResultCode.NOT_FOUND,
                message="Playlist not found or access denied.",
            )

        playlist_id: int = a_result_playlist.result().id
        a_result_role: Result[int] = await PlaylistAccess.get_user_role_in_playlist_async(
            session=session, playlist_id=playlist_id, user_id=user_id
        )
        if a_result_role.is_not_ok():
            return Result(
                code=ResultCode.NOT_FOUND,
                message="Playlist not found or access denied.",
            )

        role_key: int = a_result_role.result()
        role = PlaylistContributorRoleEnum(role_key)
        if role not in [
            PlaylistContributorRoleEnum.OWNER,
            PlaylistContributorRoleEnum.EDITOR,
        ]:
            return Result(code=ResultCode.BAD_REQUEST, message="Insufficient permissions.")

        a_result_media = await MediaAccess.get_media_from_public_id_async(
            session=session,
            public_id=media_public_id,
            media_type_keys=None,
        )
        if a_result_media.is_not_ok():
            return Result(code=a_result_media.code(), message=a_result_media.message())

        media_row = a_result_media.result()

        # Prevent adding a playlist to itself
        media_type_enum = MediaTypeEnum(media_row.media_type_key)
        if media_type_enum == MediaTypeEnum.PLAYLIST and media_public_id == playlist_public_id:
            return Result(
                code=ResultCode.BAD_REQUEST,
                message="Cannot add a playlist to itself.",
            )

        a_result: Result[CorePlaylistMediaRow] = await PlaylistAccess.add_media_to_playlist_async(
            session=session,
            playlist_id=playlist_id,
            media_id=media_row.id,
        )
        if a_result.is_not_ok():
            logger.error(f"Error adding media to playlist. {a_result.info()}")
            return Result(
                code=a_result.code(),
                message=a_result.message(),
            )

        playlist_media = a_result.result()
        media_type = MediaTypeEnum(media_row.media_type_key)

        a_result_contributors: Result[
            list[CorePlaylistContributorRow]
        ] = await PlaylistAccess.get_contributors_async(session=session, playlist_id=playlist_id)
        if a_result_contributors.is_ok():
            message = MediaAddedToPlaylistMessage(
                publicId=media_row.public_id,
                playlistPublicId=playlist_public_id,
                position=playlist_media.position,
            )
            for contributor in a_result_contributors.result():
                await SendToUser.send_to_user(user_id=contributor.user_id, message=message)

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=PlaylistMediaAddModel(
                id=playlist_media.id,
                position=playlist_media.position,
                media_type=media_type,
                media_id=media_row.public_id,
                provider_id=media_row.provider_id,
            ),
        )

    @staticmethod
    async def set_media_expanded_async(
        session: AsyncSession,
        user_id: int,
        playlist_public_id: str,
        media_public_id: str,
        is_expanded: bool,
    ) -> Result[bool]:
        """Set expanded state for a playlist media item."""

        # Look up playlist internal id
        a_result_playlist: Result[
            CorePlaylistRow
        ] = await PlaylistAccess.get_playlist_by_public_id_async(
            session=session, public_id=playlist_public_id
        )
        if a_result_playlist.is_not_ok():
            return Result(
                code=ResultCode.NOT_FOUND,
                message="Playlist not found.",
            )
        playlist: CorePlaylistRow = a_result_playlist.result()

        # Look up media internal id
        a_result_media: Result[CoreMediaRow] = await MediaAccess.get_media_from_public_id_async(
            session=session,
            public_id=media_public_id,
            media_type_keys=None,
        )
        if a_result_media.is_not_ok():
            return Result(
                code=ResultCode.NOT_FOUND,
                message="Media not found.",
            )
        media: CoreMediaRow = a_result_media.result()

        # Look up playlist_media.id
        a_result_pm: Result[
            CorePlaylistMediaRow
        ] = await PlaylistAccess.get_playlist_media_by_media_id_async(
            session=session,
            playlist_id=playlist.id,
            media_id=media.id,
        )
        if a_result_pm.is_not_ok():
            return Result(
                code=ResultCode.NOT_FOUND,
                message="Playlist media not found.",
            )
        playlist_media: CorePlaylistMediaRow = a_result_pm.result()

        return await PlaylistAccess.set_user_media_expanded_async(
            session=session,
            user_id=user_id,
            playlist_id=playlist.id,
            playlist_media_id=playlist_media.id,
            is_expanded=is_expanded,
        )
