from dataclasses import dataclass

from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.artist import CoreArtistRow
from core.access.db.ormModels.artist_genre import CoreArtistGenreRow
from core.access.db.ormModels.genre import CoreGenreRow
from core.access.db.ormModels.media import CoreMediaRow
from core.access.mediaAccess import MediaAccess
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.utils.createId import create_id
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


@dataclass(frozen=True)
class NewCoreArtist:
    """First values of an artist that core creates from a source."""

    name: str
    image_id: int | None
    provider_url: str


class CoreArtistAccess:
    @staticmethod
    @safe_async
    async def create_artist_async(
        session: AsyncSession,
        provider_id: int,
        provider_url: str,
        name: str,
        image_id: int | None,
    ) -> Result[CoreArtistRow]:
        """Create an artist in core with its first values from the source. The provider then
        stores its original record under the returned id."""
        media_result = await MediaAccess.create_media_async(
            session=session,
            provider_id=provider_id,
            media_type=MediaTypeEnum.ARTIST,
            provider_url=provider_url,
        )
        if media_result.is_not_ok():
            logger.error(f"Failed to create the core media of an artist. {media_result.info()}")
            return Result(code=media_result.code(), message=media_result.message())

        artist = CoreArtistRow(id=media_result.result().id, name=name, image_id=image_id)
        session.add(artist)
        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=artist)

    @staticmethod
    @safe_async
    async def create_artists_async(
        session: AsyncSession, provider_id: int, artists: list[NewCoreArtist]
    ) -> Result[list[CoreArtistRow]]:
        """Create many artists in core with two inserts, keeping the given order."""
        medias = [
            CoreMediaRow(
                public_id=create_id(32),
                provider_id=provider_id,
                media_type_key=MediaTypeEnum.ARTIST.value,
                provider_url=artist.provider_url,
            )
            for artist in artists
        ]
        session.add_all(medias)
        await session.flush()
        rows = [
            CoreArtistRow(id=media.id, name=artist.name, image_id=artist.image_id)
            for media, artist in zip(medias, artists, strict=True)
        ]
        session.add_all(rows)
        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=rows)

    @staticmethod
    @safe_async
    async def set_artist_genres_async(
        session: AsyncSession, artist_id: int, genre_names: list[str]
    ) -> ResultCode:
        """Replace the genres of a core artist, creating genres that do not exist yet."""
        await session.execute(
            delete(CoreArtistGenreRow).where(CoreArtistGenreRow.artist_id == artist_id)
        )
        names = sorted({name for name in genre_names if name})
        if not names:
            return ResultCode(code=ResultCode.OK, message="OK")

        await session.execute(
            insert(CoreGenreRow)
            .values([{"name": name} for name in names])
            .on_conflict_do_nothing(index_elements=[CoreGenreRow.name])
        )
        genre_ids = (
            await session.execute(select(CoreGenreRow.id).where(CoreGenreRow.name.in_(names)))
        ).scalars()
        session.add_all(
            [CoreArtistGenreRow(artist_id=artist_id, genre_id=genre_id) for genre_id in genre_ids]
        )
        await session.flush()
        return ResultCode(code=ResultCode.OK, message="OK")
