from logging import Logger
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.media import CoreMediaRow
from core.access.mediaAccess import MediaAccess
from core.access.userAccess import UserAccess
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.enums.playlistContributorRoleEnum import PlaylistContributorRoleEnum
from core.framework.media.image import Image
from core.framework.websocket.sendToUser import SendToUser
from core.responses.baseAlbumWithSongsResponse import (
    BaseAlbumWithSongsResponse,
)
from core.responses.baseArtistResponse import BaseArtistResponse
from core.responses.basePlaylistForPlaylistResponse import (
    BasePlaylistForPlaylistResponse,
)
from core.responses.basePlaylistWithMediasResponse import (
    BasePlaylistWithMediasResponse,
    PlaylistResponseItem,
)
from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from core.responses.baseStationResponse import BaseStationResponse
from core.responses.baseVideoResponse import BaseVideoResponse
from core.responses.mediaAddedToPlaylistMessage import (
    MediaAddedToPlaylistMessage,
)
from core.responses.mediaRemovedFromPlaylistMessage import (
    MediaRemovedFromPlaylistMessage,
)
from core.responses.playlistCreatedMessage import PlaylistCreatedMessage
from core.responses.playlistDeletedMessage import PlaylistDeletedMessage
from core.responses.playlistRenamedMessage import PlaylistRenamedMessage
from core.types.playlistContributor import PlaylistContributor
from default.access.db.ormModels.playlist import PlaylistRow
from default.access.db.ormModels.playlist_contributor import (
    PlaylistContributorRow,
)
from default.access.db.ormModels.playlist_media import PlaylistMediaRow
from default.access.playlistAccess import PlaylistAccess
from default.framework.coreMedia import update_core_async as update_default_core_async
from default.framework.default import Default
from default.framework.models.playlist import (
    MediaInfoModel,
    PlaylistContributorAddModel,
    PlaylistContributorModel,
    PlaylistMediaAddModel,
    PlaylistMediaModel,
    PlaylistModel,
    PlaylistWithDetailsModel,
)
from default.framework.models.playlistMediaItem import PlaylistMediaItem
from logger import getLogger
from result import Result, ResultCode

logger: Logger = getLogger(__name__)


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
    async def create_playlist_async(
        session: AsyncSession,
        name: str,
        owner_id: int,
        description: str | None = None,
        is_public: bool = True,
    ) -> Result[PlaylistModel]:

        a_result_provider_id: Result[int] = Default.provider.get_id()
        if a_result_provider_id.is_not_ok():
            logger.error(f"Error getting provider id. {a_result_provider_id.info()}")
            return Result(code=a_result_provider_id.code(), message=a_result_provider_id.message())

        a_result_image = await Image.ensure_default_image_async(
            session=session, filename="playlist-placeholder.png"
        )
        if a_result_image.is_not_ok():
            logger.error(f"Error preparing playlist placeholder. {a_result_image.info()}")
            return Result(code=a_result_image.code(), message=a_result_image.message())

        a_result_playlist = await PlaylistAccess.create_playlist_async(
            session=session,
            name=name,
            provider_id=a_result_provider_id.result(),
            image_id=a_result_image.result().id,
            owner_id=owner_id,
            description=description,
            is_public=is_public,
        )
        if a_result_playlist.is_ok():
            core_update = await update_default_core_async(
                session=session, media_ids=[a_result_playlist.result().id]
            )
            if core_update.is_not_ok():
                logger.error("Cannot update basic core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
        if a_result_playlist.is_not_ok():
            logger.error(f"Error creating playlist. {a_result_playlist.info()}")
            return Result(
                code=a_result_playlist.code(),
                message=a_result_playlist.message(),
            )

        playlist = a_result_playlist.result()
        provider_write = await PlaylistAccess.add_contributor_async(
            session=session,
            playlist_id=playlist.id,
            user_id=owner_id,
            role_key=PlaylistContributorRoleEnum.OWNER.value,
        )
        if provider_write.is_ok():
            core_update = await update_default_core_async(session=session, media_ids=[playlist.id])
            if core_update.is_not_ok():
                logger.error("Cannot update basic core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
        if provider_write.is_not_ok():
            logger.error("Provider write failed: %s", provider_write.info())
            return Result(code=provider_write.code(), message=provider_write.message())

        await UserAccess.add_user_library_media(
            session=session, user_id=owner_id, media_id=playlist.id
        )

        await session.commit()
        await SendToUser.send_to_user(
            user_id=owner_id,
            message=PlaylistCreatedMessage(publicId=playlist.core_playlist.public_id),
        )

        result_image_url: Result[str] = await Image.get_internal_image_url_async(playlist.image)
        if result_image_url.is_not_ok():
            return Result[PlaylistModel].from_result(result_image_url)

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=PlaylistModel(
                id=playlist.id,
                public_id=playlist.core_playlist.public_id,
                name=playlist.name,
                description=playlist.description,
                image_url=result_image_url.result(),
                is_public=playlist.is_public,
                owner_id=playlist.owner_id,
                date_added=playlist.date_added,
                date_updated=playlist.date_updated,
            ),
        )

    @staticmethod
    async def get_playlist_async(
        session: AsyncSession,
        playlist_public_id: str,
        user_id: int | None = None,
        include_medias: bool = True,
    ) -> Result[PlaylistWithDetailsModel]:
        a_result_playlist: Result[
            PlaylistRow
        ] = await PlaylistAccess.get_playlist_by_public_id_async(
            session=session, public_id=playlist_public_id
        )
        if a_result_playlist.is_not_ok():
            logger.error(f"Error getting playlist. {a_result_playlist.info()}")
            return Result(
                code=a_result_playlist.code(),
                message=a_result_playlist.message(),
            )

        playlist: PlaylistRow = a_result_playlist.result()

        if not playlist.is_public and user_id:
            a_result_role: Result[int] = await PlaylistAccess.get_user_role_in_playlist_async(
                session=session, playlist_id=playlist.id, user_id=user_id
            )
            if a_result_role.is_not_ok():
                return Result(code=ResultCode.NOT_FOUND, message="Playlist not found.")

        a_result_medias: Result[list[PlaylistMediaRow]] = (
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

        medias: list[PlaylistMediaRow] = a_result_medias.result()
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
            list[PlaylistContributorRow]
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

        result_image_url: Result[str] = await Image.get_internal_image_url_async(playlist.image)
        if result_image_url.is_not_ok():
            return Result[PlaylistWithDetailsModel].from_result(result_image_url)

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=PlaylistWithDetailsModel(
                id=playlist.id,
                public_id=playlist.core_playlist.public_id,
                name=playlist.name,
                description=playlist.description,
                image_url=result_image_url.result(),
                is_public=playlist.is_public,
                owner_id=playlist.owner_id,
                date_added=playlist.date_added,
                date_updated=playlist.date_updated,
                medias=visible_medias,
                contributors=contributors,
            ),
        )

    @staticmethod
    async def get_user_playlists_async(
        session: AsyncSession, user_id: int, owned_only: bool = False
    ) -> Result[list[PlaylistModel]]:
        a_result_playlists: Result[
            list[PlaylistRow]
        ] = await PlaylistAccess.get_user_playlists_async(
            session=session, user_id=user_id, owned_only=owned_only
        )
        if a_result_playlists.is_not_ok():
            logger.error(f"Error getting user playlists. {a_result_playlists.info()}")
            return Result(
                code=a_result_playlists.code(),
                message=a_result_playlists.message(),
            )

        playlists: list[PlaylistRow] = a_result_playlists.result()
        result_playlists: list[PlaylistModel] = []
        for p in playlists:
            result_image_url: Result[str] = await Image.get_internal_image_url_async(p.image)
            if result_image_url.is_not_ok():
                return Result[list[PlaylistModel]].from_result(result_image_url)

            result_playlists.append(
                PlaylistModel(
                    id=p.id,
                    public_id=p.core_playlist.public_id,
                    name=p.name,
                    description=p.description,
                    image_url=result_image_url.result(),
                    is_public=p.is_public,
                    owner_id=p.owner_id,
                    date_added=p.date_added,
                    date_updated=p.date_updated,
                )
            )

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=result_playlists,
        )

    @staticmethod
    async def update_playlist_async(
        session: AsyncSession,
        playlist_public_id: str,
        user_id: int,
        name: str | None = None,
        description: str | None = None,
        is_public: bool | None = None,
    ) -> Result[PlaylistModel]:
        a_result_playlist: Result[
            PlaylistRow
        ] = await PlaylistAccess.get_playlist_by_public_id_async(
            session=session, public_id=playlist_public_id
        )
        if a_result_playlist.is_not_ok():
            return Result(
                code=ResultCode.NOT_FOUND,
                message="Playlist not found or access denied.",
            )

        old_name: str = a_result_playlist.result().name
        playlist_id: int = a_result_playlist.result().id
        a_result_role = await PlaylistAccess.get_user_role_in_playlist_async(
            session=session, playlist_id=playlist_id, user_id=user_id
        )
        if a_result_role.is_not_ok():
            return Result(
                code=ResultCode.NOT_FOUND,
                message="Playlist not found or access denied.",
            )

        role = PlaylistContributorRoleEnum(a_result_role.result())
        if role not in [
            PlaylistContributorRoleEnum.OWNER,
            PlaylistContributorRoleEnum.EDITOR,
        ]:
            return Result(code=ResultCode.BAD_REQUEST, message="Insufficient permissions.")

        a_result_playlist: Result[PlaylistRow] = await PlaylistAccess.update_playlist_async(
            session=session,
            playlist_id=playlist_id,
            name=name,
            description=description,
            is_public=is_public,
        )
        if a_result_playlist.is_ok():
            core_update = await update_default_core_async(session=session, media_ids=[playlist_id])
            if core_update.is_not_ok():
                logger.error("Cannot update basic core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
        if a_result_playlist.is_not_ok():
            logger.error(f"Error updating playlist. {a_result_playlist.info()}")
            return Result(
                code=a_result_playlist.code(),
                message=a_result_playlist.message(),
            )

        playlist: PlaylistRow = a_result_playlist.result()

        await session.commit()
        if name is not None and name != old_name:
            await SendToUser.send_to_user(
                user_id=user_id,
                message=PlaylistRenamedMessage(
                    publicId=playlist.core_playlist.public_id,
                    name=playlist.name,
                ),
            )

        result_image_url: Result[str] = await Image.get_internal_image_url_async(playlist.image)
        if result_image_url.is_not_ok():
            return Result[PlaylistModel].from_result(result_image_url)

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=PlaylistModel(
                id=playlist.id,
                public_id=playlist.core_playlist.public_id,
                name=playlist.name,
                description=playlist.description,
                image_url=result_image_url.result(),
                is_public=playlist.is_public,
                owner_id=playlist.owner_id,
                date_added=playlist.date_added,
                date_updated=playlist.date_updated,
            ),
        )

    @staticmethod
    async def delete_playlist_async(
        session: AsyncSession, playlist_public_id: str, user_id: int
    ) -> Result[bool]:
        a_result_playlist: Result[
            PlaylistRow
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

        role = PlaylistContributorRoleEnum(a_result_role.result())
        if role != PlaylistContributorRoleEnum.OWNER:
            return Result(code=ResultCode.BAD_REQUEST, message="Only owner can delete playlist.")

        playlist_public_id_to_delete: str = a_result_playlist.result().core_playlist.public_id

        a_result: Result[bool] = await PlaylistAccess.delete_playlist_async(
            session=session, playlist_id=playlist_id
        )
        if a_result.is_ok():
            core_update = await update_default_core_async(session=session, media_ids=[playlist_id])
            if core_update.is_not_ok():
                logger.error("Cannot update basic core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
        if a_result.is_not_ok():
            logger.error(f"Error deleting playlist. {a_result.info()}")
            return Result(
                code=a_result.code(),
                message=a_result.message(),
            )

        await session.commit()
        await SendToUser.send_to_user(
            user_id=user_id,
            message=PlaylistDeletedMessage(publicId=playlist_public_id_to_delete),
        )

        return Result(code=ResultCode.OK, message="OK", result=True)

    @staticmethod
    async def add_media_to_playlist_async(
        session: AsyncSession,
        playlist_public_id: str,
        user_id: int,
        media_public_id: str,
    ) -> Result[PlaylistMediaAddModel]:
        a_result_playlist: Result[
            PlaylistRow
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

        a_result: Result[PlaylistMediaRow] = await PlaylistAccess.add_media_to_playlist_async(
            session=session,
            playlist_id=playlist_id,
            media_id=media_row.id,
        )
        if a_result.is_ok():
            core_update = await update_default_core_async(session=session, media_ids=[playlist_id])
            if core_update.is_not_ok():
                logger.error("Cannot update basic core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
        if a_result.is_not_ok():
            logger.error(f"Error adding media to playlist. {a_result.info()}")
            return Result(
                code=a_result.code(),
                message=a_result.message(),
            )

        playlist_media = a_result.result()
        media_type = MediaTypeEnum(media_row.media_type_key)

        a_result_contributors: Result[
            list[PlaylistContributorRow]
        ] = await PlaylistAccess.get_contributors_async(session=session, playlist_id=playlist_id)
        await session.commit()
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
    async def remove_media_from_playlist_async(
        session: AsyncSession,
        playlist_public_id: str,
        media_public_id: str,
        user_id: int,
    ) -> Result[bool]:
        a_result_playlist: Result[
            PlaylistRow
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

        a_result_playlist_media: Result[
            PlaylistMediaRow
        ] = await PlaylistAccess.get_playlist_media_by_media_id_async(
            session=session, playlist_id=playlist_id, media_id=media_row.id
        )
        if a_result_playlist_media.is_not_ok():
            return Result(
                code=a_result_playlist_media.code(),
                message=a_result_playlist_media.message(),
            )

        playlist_media_id: int = a_result_playlist_media.result().id

        a_result: Result[bool] = await PlaylistAccess.remove_media_from_playlist_async(
            session=session, playlist_media_id=playlist_media_id
        )
        if a_result.is_ok():
            core_update = await update_default_core_async(session=session, media_ids=[playlist_id])
            if core_update.is_not_ok():
                logger.error("Cannot update basic core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
        if a_result.is_not_ok():
            logger.error(f"Error removing media from playlist. {a_result.info()}")
            return Result(
                code=a_result.code(),
                message=a_result.message(),
            )

        a_result_contributors: Result[
            list[PlaylistContributorRow]
        ] = await PlaylistAccess.get_contributors_async(session=session, playlist_id=playlist_id)
        await session.commit()
        if a_result_contributors.is_ok():
            message = MediaRemovedFromPlaylistMessage(
                publicId=media_row.public_id,
                playlistPublicId=playlist_public_id,
            )
            for contributor in a_result_contributors.result():
                await SendToUser.send_to_user(user_id=contributor.user_id, message=message)

        return Result(code=ResultCode.OK, message="OK", result=True)

    @staticmethod
    async def add_contributor_async(
        session: AsyncSession,
        playlist_public_id: str,
        owner_id: int,
        new_user_public_id: str,
        role: PlaylistContributorRoleEnum,
    ) -> Result[PlaylistContributorAddModel]:
        a_result_playlist: Result[
            PlaylistRow
        ] = await PlaylistAccess.get_playlist_by_public_id_async(
            session=session, public_id=playlist_public_id
        )
        if a_result_playlist.is_not_ok():
            return Result(
                code=ResultCode.NOT_FOUND,
                message="Playlist not found or access denied.",
            )

        playlist_id: int = a_result_playlist.result().id

        a_result_role = await PlaylistAccess.get_user_role_in_playlist_async(
            session=session, playlist_id=playlist_id, user_id=owner_id
        )
        if a_result_role.is_not_ok():
            return Result(
                code=ResultCode.NOT_FOUND,
                message="Playlist not found or access denied.",
            )

        role_enum = PlaylistContributorRoleEnum(a_result_role.result())
        if role_enum != PlaylistContributorRoleEnum.OWNER:
            return Result(code=ResultCode.BAD_REQUEST, message="Only owner can add contributors.")

        a_result_new_user = await UserAccess.get_user_from_public_id_async(
            session=session, public_id=new_user_public_id
        )
        if a_result_new_user.is_not_ok():
            return Result(
                code=ResultCode.NOT_FOUND,
                message="User not found.",
            )

        new_user_id: int = a_result_new_user.result().id

        a_result = await PlaylistAccess.add_contributor_async(
            session=session,
            playlist_id=playlist_id,
            user_id=new_user_id,
            role_key=role.value,
        )
        if a_result.is_ok():
            core_update = await update_default_core_async(session=session, media_ids=[playlist_id])
            if core_update.is_not_ok():
                logger.error("Cannot update basic core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
        if a_result.is_not_ok():
            logger.error(f"Error adding contributor. {a_result.info()}")
            return Result(
                code=a_result.code(),
                message=a_result.message(),
            )

        contributor: PlaylistContributorRow = a_result.result()
        return Result(
            code=ResultCode.OK,
            message="OK",
            result=PlaylistContributorAddModel(
                user_id=contributor.user_id,
                role=role,
            ),
        )

    @staticmethod
    async def remove_contributor_async(
        session: AsyncSession,
        playlist_public_id: str,
        owner_id: int,
        target_user_public_id: str,
    ) -> Result[bool]:
        a_result_playlist: Result[
            PlaylistRow
        ] = await PlaylistAccess.get_playlist_by_public_id_async(
            session=session, public_id=playlist_public_id
        )
        if a_result_playlist.is_not_ok():
            return Result(
                code=ResultCode.NOT_FOUND,
                message="Playlist not found or access denied.",
            )

        playlist_id: int = a_result_playlist.result().id

        a_result_role = await PlaylistAccess.get_user_role_in_playlist_async(
            session=session, playlist_id=playlist_id, user_id=owner_id
        )
        if a_result_role.is_not_ok():
            return Result(
                code=ResultCode.NOT_FOUND,
                message="Playlist not found or access denied.",
            )

        role = PlaylistContributorRoleEnum(a_result_role.result())
        if role != PlaylistContributorRoleEnum.OWNER:
            return Result(
                code=ResultCode.BAD_REQUEST,
                message="Only owner can remove contributors.",
            )

        a_result_target_user = await UserAccess.get_user_from_public_id_async(
            session=session, public_id=target_user_public_id
        )
        if a_result_target_user.is_not_ok():
            return Result(
                code=ResultCode.NOT_FOUND,
                message="User not found.",
            )

        target_user_id: int = a_result_target_user.result().id

        a_result = await PlaylistAccess.remove_contributor_async(
            session=session, playlist_id=playlist_id, user_id=target_user_id
        )
        if a_result.is_ok():
            core_update = await update_default_core_async(session=session, media_ids=[playlist_id])
            if core_update.is_not_ok():
                logger.error("Cannot update basic core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
        if a_result.is_not_ok():
            logger.error(f"Error removing contributor. {a_result.info()}")
            return Result(
                code=a_result.code(),
                message=a_result.message(),
            )

        return Result(code=ResultCode.OK, message="OK", result=True)

    @staticmethod
    async def disable_media_for_user_async(
        session: AsyncSession,
        playlist_public_id: str,
        user_id: int,
        playlist_media_public_id: str,
    ) -> Result[bool]:
        a_result_playlist: Result[
            PlaylistRow
        ] = await PlaylistAccess.get_playlist_by_public_id_async(
            session=session, public_id=playlist_public_id
        )
        if a_result_playlist.is_not_ok():
            return Result(
                code=ResultCode.NOT_FOUND,
                message="Playlist not found.",
            )

        playlist_id: int = a_result_playlist.result().id

        a_result_media = await MediaAccess.get_media_from_public_id_async(
            session=session,
            public_id=playlist_media_public_id,
            media_type_keys=None,
        )
        if a_result_media.is_not_ok():
            return Result(code=a_result_media.code(), message=a_result_media.message())

        media_row = a_result_media.result()

        a_result_playlist_media: Result[
            PlaylistMediaRow
        ] = await PlaylistAccess.get_playlist_media_by_media_id_async(
            session=session,
            playlist_id=playlist_id,
            media_id=media_row.id,
        )
        if a_result_playlist_media.is_not_ok():
            logger.error(f"Error getting playlist media. {a_result_playlist_media.info()}")
            return Result(
                code=a_result_playlist_media.code(),
                message=a_result_playlist_media.message(),
            )

        playlist_media_id: int = a_result_playlist_media.result().id

        a_result = await PlaylistAccess.disable_media_for_user_async(
            session=session, user_id=user_id, playlist_media_id=playlist_media_id
        )
        if a_result.is_ok():
            core_update = await update_default_core_async(session=session, media_ids=[playlist_id])
            if core_update.is_not_ok():
                logger.error("Cannot update basic core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
        if a_result.is_not_ok():
            logger.error(f"Error disabling media. {a_result.info()}")
            return Result(
                code=a_result.code(),
                message=a_result.message(),
            )

        return Result(code=ResultCode.OK, message="OK", result=True)

    @staticmethod
    async def enable_media_for_user_async(
        session: AsyncSession,
        playlist_public_id: str,
        user_id: int,
        playlist_media_public_id: str,
    ) -> Result[bool]:
        a_result_playlist: Result[
            PlaylistRow
        ] = await PlaylistAccess.get_playlist_by_public_id_async(
            session=session, public_id=playlist_public_id
        )
        if a_result_playlist.is_not_ok():
            return Result(
                code=ResultCode.NOT_FOUND,
                message="Playlist not found.",
            )

        playlist_id: int = a_result_playlist.result().id

        a_result_media = await MediaAccess.get_media_from_public_id_async(
            session=session,
            public_id=playlist_media_public_id,
            media_type_keys=None,
        )
        if a_result_media.is_not_ok():
            return Result(code=a_result_media.code(), message=a_result_media.message())

        media_row = a_result_media.result()

        a_result_playlist_media: Result[
            PlaylistMediaRow
        ] = await PlaylistAccess.get_playlist_media_by_media_id_async(
            session=session,
            playlist_id=playlist_id,
            media_id=media_row.id,
        )
        if a_result_playlist_media.is_not_ok():
            logger.error(f"Error getting playlist media. {a_result_playlist_media.info()}")
            return Result(
                code=a_result_playlist_media.code(),
                message=a_result_playlist_media.message(),
            )

        playlist_media_id: int = a_result_playlist_media.result().id

        a_result = await PlaylistAccess.enable_media_for_user_async(
            session=session, user_id=user_id, playlist_media_id=playlist_media_id
        )
        if a_result.is_ok():
            core_update = await update_default_core_async(session=session, media_ids=[playlist_id])
            if core_update.is_not_ok():
                logger.error("Cannot update basic core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
        if a_result.is_not_ok():
            logger.error(f"Error enabling media. {a_result.info()}")
            return Result(
                code=a_result.code(),
                message=a_result.message(),
            )

        return Result(code=ResultCode.OK, message="OK", result=True)

    @staticmethod
    async def build_playlist_response_async(
        session: AsyncSession,
        playlist: PlaylistWithDetailsModel,
        owner: BaseArtistResponse,
        user_id: int,
        _visited_playlist_ids: set[str] | None = None,
    ) -> Result[BasePlaylistWithMediasResponse]:
        """Build a BasePlaylistResponse from a PlaylistWithDetailsModel."""

        from core.framework import providers as provider_utils

        # Track visited playlist IDs to prevent infinite recursion from circular references
        if _visited_playlist_ids is None:
            _visited_playlist_ids = {playlist.public_id}
        else:
            _visited_playlist_ids = _visited_playlist_ids | {playlist.public_id}

        # Fetch expanded states for this user + playlist
        a_result_expanded: Result[
            dict[int, bool]
        ] = await PlaylistAccess.get_user_media_expanded_map_async(
            session=session, user_id=user_id, playlist_id=playlist.id
        )
        expanded_map: dict[int, bool] = (
            a_result_expanded.result() if a_result_expanded.is_ok() else {}
        )

        # Group media items by (provider_id, media_type)
        groups: dict[tuple[int, MediaTypeEnum], list[PlaylistMediaItem]] = {}
        for idx, media in enumerate(playlist.medias):
            key = (media.provider_id, media.media_type)
            groups.setdefault(key, []).append(
                PlaylistMediaItem(
                    index=idx,
                    media_id=media.media_id,
                    playlist_media_id=media.id,
                )
            )

        # Map index -> PlaylistResponseItem
        result_map: dict[int, Any] = {}

        for (provider_id, media_type), items in groups.items():
            provider = provider_utils.find_media_provider(provider_id)
            if provider is None:
                logger.error(f"Provider not found for provider_id {provider_id}")
                continue

            public_ids = [m.media_id for m in items]
            playlist_media_ids = [m.playlist_media_id for m in items]
            indices = [m.index for m in items]

            if media_type == MediaTypeEnum.SONG:
                a_result = await provider.get_songs_async(session=session, public_ids=public_ids)
                if a_result.is_ok():
                    for idx, resp, pm_id in zip(indices, a_result.result(), playlist_media_ids):
                        result_map[idx] = PlaylistResponseItem(
                            item=resp,
                            addedAt=playlist.date_added,
                            expanded=expanded_map.get(pm_id, False),
                        )

            elif media_type == MediaTypeEnum.VIDEO:
                a_result = await provider.get_videos_async(session=session, public_ids=public_ids)
                if a_result.is_ok():
                    for idx, resp, pm_id in zip(indices, a_result.result(), playlist_media_ids):
                        result_map[idx] = PlaylistResponseItem(
                            item=resp,
                            addedAt=playlist.date_added,
                            expanded=expanded_map.get(pm_id, False),
                        )

            elif media_type == MediaTypeEnum.ALBUM:
                a_result = await provider.get_albums_async(session=session, public_ids=public_ids)
                if a_result.is_ok():
                    for idx, resp, pm_id in zip(indices, a_result.result(), playlist_media_ids):
                        result_map[idx] = PlaylistResponseItem(
                            item=resp,
                            addedAt=playlist.date_added,
                            expanded=expanded_map.get(pm_id, False),
                        )

            elif media_type == MediaTypeEnum.PLAYLIST:
                # Filter out already-visited playlists to prevent circular recursion
                non_visited_public_ids: list[str] = []
                non_visited_indices: list[int] = []
                non_visited_pm_ids: list[int] = []
                for idx, pid, pm_id in zip(indices, public_ids, playlist_media_ids):
                    if pid in _visited_playlist_ids:
                        logger.warning(
                            f"Skipping circular playlist reference: {pid} already in ancestor chain"
                        )
                    else:
                        non_visited_public_ids.append(pid)
                        non_visited_indices.append(idx)
                        non_visited_pm_ids.append(pm_id)

                if non_visited_public_ids:
                    from default.framework.provider.defaultProvider import (
                        DefaultProvider,
                    )

                    if isinstance(provider, DefaultProvider):
                        a_result = await provider.get_playlists_with_medias_async(
                            session=session,
                            user_id=playlist.owner_id,
                            public_ids=non_visited_public_ids,
                            _visited_playlist_ids=_visited_playlist_ids,
                        )
                    else:
                        a_result = await provider.get_playlists_with_medias_async(
                            session=session,
                            user_id=playlist.owner_id,
                            public_ids=non_visited_public_ids,
                        )
                    if a_result.is_ok():
                        for idx, resp, pm_id in zip(
                            non_visited_indices,
                            a_result.result(),
                            non_visited_pm_ids,
                        ):
                            playlist_for_playlist = BasePlaylistForPlaylistResponse(
                                type=resp.type,
                                provider=resp.provider,
                                publicId=resp.publicId,
                                url=resp.url,
                                providerUrl=resp.providerUrl,
                                name=resp.name,
                                imageUrl=resp.imageUrl,
                                owner=resp.owner.name,
                                description=resp.description,
                                itemCount=len(resp.medias),
                                medias=resp.medias,
                                contributors=resp.contributors,
                            )
                            result_map[idx] = PlaylistResponseItem(
                                item=playlist_for_playlist,
                                addedAt=playlist.date_added,
                                expanded=expanded_map.get(pm_id, False),
                            )

        # Build medias list in original order
        medias: list[
            PlaylistResponseItem[BaseSongWithAlbumResponse]
            | PlaylistResponseItem[BaseVideoResponse]
            | PlaylistResponseItem[BaseStationResponse]
            | PlaylistResponseItem[BasePlaylistForPlaylistResponse]
            | PlaylistResponseItem[BaseAlbumWithSongsResponse]
        ] = []
        for idx in range(len(playlist.medias)):
            if idx in result_map:
                medias.append(result_map[idx])

        contributor_responses: list[PlaylistContributor] = []
        for c in playlist.contributors:
            a_result_user = await UserAccess.get_user_from_id(session=session, user_id=c.user_id)
            if a_result_user.is_not_ok():
                continue
            user = a_result_user.result()
            contributor_responses.append(
                PlaylistContributor(
                    userPublicId=user.public_id,
                    username=user.username,
                    role=PlaylistContributorRoleEnum(c.role_key),
                )
            )

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=BasePlaylistWithMediasResponse(
                type="playlist",
                description=playlist.description,
                provider=Default.provider_name,
                publicId=playlist.public_id,
                url=f"/playlist/{playlist.public_id}",
                providerUrl="",
                name=playlist.name,
                medias=medias,
                contributors=contributor_responses,
                imageUrl=playlist.image_url,
                owner=owner,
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
            PlaylistRow
        ] = await PlaylistAccess.get_playlist_by_public_id_async(
            session=session, public_id=playlist_public_id
        )
        if a_result_playlist.is_not_ok():
            return Result(
                code=ResultCode.NOT_FOUND,
                message="Playlist not found.",
            )
        playlist: PlaylistRow = a_result_playlist.result()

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
            PlaylistMediaRow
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
        playlist_media: PlaylistMediaRow = a_result_pm.result()

        provider_write = await PlaylistAccess.set_user_media_expanded_async(
            session=session,
            user_id=user_id,
            playlist_id=playlist.id,
            playlist_media_id=playlist_media.id,
            is_expanded=is_expanded,
        )
        if provider_write.is_ok():
            core_update = await update_default_core_async(session=session, media_ids=[playlist.id])
            if core_update.is_not_ok():
                logger.error("Cannot update basic core media: %s", core_update.info())
                return Result(code=core_update.code(), message=core_update.message())
        return provider_write
