from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.album import CoreAlbumRow
from core.access.db.ormModels.album_artist import CoreAlbumArtistRow
from core.access.mediaAccess import MediaAccess
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class CoreAlbumAccess:
    @staticmethod
    @safe_async
    async def create_album_async(
        session: AsyncSession,
        provider_id: int,
        provider_url: str,
        name: str,
        release_date: str,
        image_id: int | None,
        artist_ids: list[int],
    ) -> Result[CoreAlbumRow]:
        """Create an album in core with its first values from the source. The artists must
        already exist in core; their order is kept."""
        media_result = await MediaAccess.create_media_async(
            session=session,
            provider_id=provider_id,
            media_type=MediaTypeEnum.ALBUM,
            provider_url=provider_url,
        )
        if media_result.is_not_ok():
            logger.error(f"Failed to create the core media of an album. {media_result.info()}")
            return Result(code=media_result.code(), message=media_result.message())

        album = CoreAlbumRow(
            id=media_result.result().id,
            name=name,
            release_date=release_date,
            image_id=image_id,
        )
        session.add(album)
        await session.flush()
        session.add_all(
            [
                CoreAlbumArtistRow(album_id=album.id, artist_id=artist_id, position=position)
                for position, artist_id in enumerate(dict.fromkeys(artist_ids))
            ]
        )
        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=album)

    @staticmethod
    @safe_async
    async def set_album_artists_async(
        session: AsyncSession, album_id: int, artist_ids: list[int]
    ) -> Result[bool]:
        """Replace the album's credits in core, in the given order."""
        await session.execute(
            delete(CoreAlbumArtistRow).where(CoreAlbumArtistRow.album_id == album_id)
        )
        session.add_all(
            [
                CoreAlbumArtistRow(album_id=album_id, artist_id=artist_id, position=position)
                for position, artist_id in enumerate(dict.fromkeys(artist_ids))
            ]
        )
        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=True)
