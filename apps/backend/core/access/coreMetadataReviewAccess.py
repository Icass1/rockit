"""Apply an accepted metadata review to core.

Reviews correct what users see, so they change core only. The provider keeps the
original source data.
"""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.coreAlbumAccess import CoreAlbumAccess
from core.access.coreArtistAccess import CoreArtistAccess
from core.access.coreSongAccess import CoreSongAccess
from core.access.coreVideoAccess import CoreVideoAccess
from core.access.db.ormModels.album import CoreAlbumRow
from core.access.db.ormModels.artist import CoreArtistRow
from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.playlist import CorePlaylistRow
from core.access.db.ormModels.song import CoreSongRow
from core.access.db.ormModels.song_artist import CoreSongArtistRow
from core.access.db.ormModels.station import CoreStationRow
from core.access.db.ormModels.video import CoreVideoRow
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)

# The fields a review may change, per media type.
_ALLOWED_FIELDS: dict[int, set[str]] = {
    MediaTypeEnum.SONG.value: {"title", "artist", "album"},
    MediaTypeEnum.VIDEO.value: {"title", "artist"},
    MediaTypeEnum.ALBUM.value: {"title", "artist", "releaseDate"},
    MediaTypeEnum.ARTIST.value: {"title"},
    MediaTypeEnum.PLAYLIST.value: {"title"},
    MediaTypeEnum.RADIO.value: {"title"},
}

_ROWS: dict[
    int,
    type[CoreSongRow]
    | type[CoreVideoRow]
    | type[CoreAlbumRow]
    | type[CoreArtistRow]
    | type[CorePlaylistRow]
    | type[CoreStationRow],
] = {
    MediaTypeEnum.SONG.value: CoreSongRow,
    MediaTypeEnum.VIDEO.value: CoreVideoRow,
    MediaTypeEnum.ALBUM.value: CoreAlbumRow,
    MediaTypeEnum.ARTIST.value: CoreArtistRow,
    MediaTypeEnum.PLAYLIST.value: CorePlaylistRow,
    MediaTypeEnum.RADIO.value: CoreStationRow,
}


class CoreMetadataReviewAccess:
    @staticmethod
    async def _find_by_name_async(
        session: AsyncSession,
        row_type: type[CoreArtistRow] | type[CoreAlbumRow],
        name: str,
        provider_id: int,
    ) -> list[int]:
        """Ids named exactly `name`. When several match, only the reviewed media's own
        provider is kept, so a source's own artist or album wins."""
        rows = (
            await session.execute(
                select(row_type.id, CoreMediaRow.provider_id)
                .join(CoreMediaRow, CoreMediaRow.id == row_type.id)
                .where(row_type.name == name)
            )
        ).all()
        if len(rows) > 1:
            rows = [row for row in rows if row.provider_id == provider_id]
        return [row.id for row in rows]

    @staticmethod
    async def _artist_ids_async(
        session: AsyncSession, names: list[str], media: CoreMediaRow
    ) -> Result[list[int]]:
        """Resolve artist names, in credit order, to core artists, creating missing ones."""
        artist_ids: list[int] = []
        for name in dict.fromkeys(name.strip() for name in names if name.strip()):
            ids = await CoreMetadataReviewAccess._find_by_name_async(
                session=session, row_type=CoreArtistRow, name=name, provider_id=media.provider_id
            )
            if len(ids) > 1:
                logger.warning("Reviewed artist name is ambiguous")
                return Result(
                    code=ResultCode.BAD_REQUEST, message="ADMIN_METADATA_IDENTITY_REQUIRED"
                )
            if ids:
                artist_ids.append(ids[0])
                continue
            created = await CoreArtistAccess.create_artist_async(
                session=session,
                provider_id=media.provider_id,
                provider_url="",
                name=name,
                image_id=None,
            )
            if created.is_not_ok():
                logger.error(f"Cannot create reviewed artist. {created.info()}")
                return Result(code=created.code(), message=created.message())
            artist_ids.append(created.result().id)
        if not artist_ids:
            logger.warning("Reviewed artist list is empty")
            return Result(code=ResultCode.BAD_REQUEST, message="ADMIN_METADATA_INVALID")
        return Result(code=ResultCode.OK, message="OK", result=artist_ids)

    @staticmethod
    async def _album_id_async(
        session: AsyncSession, name: str, song: CoreSongRow, media: CoreMediaRow
    ) -> Result[int]:
        """Resolve an album name to a core album, creating it when none has that name."""
        ids = await CoreMetadataReviewAccess._find_by_name_async(
            session=session, row_type=CoreAlbumRow, name=name, provider_id=media.provider_id
        )
        if len(ids) > 1:
            logger.warning("Reviewed album name is ambiguous")
            return Result(code=ResultCode.BAD_REQUEST, message="ADMIN_METADATA_IDENTITY_REQUIRED")
        if ids:
            return Result(code=ResultCode.OK, message="OK", result=ids[0])
        # The new album is credited to the song's artists.
        song_artist_ids = (
            await session.execute(
                select(CoreSongArtistRow.artist_id)
                .where(CoreSongArtistRow.song_id == song.id)
                .order_by(CoreSongArtistRow.position)
            )
        ).scalars()
        created = await CoreAlbumAccess.create_album_async(
            session=session,
            provider_id=media.provider_id,
            provider_url="",
            name=name,
            release_date="",
            image_id=song.image_id,
            artist_ids=list(song_artist_ids),
        )
        if created.is_not_ok():
            logger.error(f"Cannot create reviewed album. {created.info()}")
            return Result(code=created.code(), message=created.message())
        return Result(code=ResultCode.OK, message="OK", result=created.result().id)

    @staticmethod
    @safe_async
    async def apply_async(
        session: AsyncSession, media_id: int, changes: dict[str, str | list[str]]
    ) -> Result[bool]:
        media = await session.get(CoreMediaRow, media_id)
        row_type = _ROWS.get(media.media_type_key) if media is not None else None
        if media is None or row_type is None:
            logger.warning("Unsupported reviewed media type")
            return Result(code=ResultCode.BAD_REQUEST, message="ADMIN_METADATA_UNSUPPORTED")
        if set(changes) - _ALLOWED_FIELDS[media.media_type_key]:
            logger.warning("Metadata fields do not match the media type")
            return Result(code=ResultCode.BAD_REQUEST, message="ADMIN_METADATA_UNSUPPORTED")
        row = await session.get(row_type, media.id, with_for_update=True)
        if row is None:
            logger.warning("Reviewed core record unavailable")
            return Result(code=ResultCode.NOT_FOUND, message="ADMIN_METADATA_IDENTITY_REQUIRED")

        artists = changes.get("artist")
        album = changes.get("album")
        release_date = changes.get("releaseDate")
        title = changes.get("title")
        if artists is not None:
            artist_ids = await CoreMetadataReviewAccess._artist_ids_async(
                session=session,
                names=[artists] if isinstance(artists, str) else artists,
                media=media,
            )
            if artist_ids.is_not_ok():
                return Result(code=artist_ids.code(), message=artist_ids.message())
            if isinstance(row, CoreSongRow):
                credited = await CoreSongAccess.set_song_artists_async(
                    session=session, song_id=row.id, artist_ids=artist_ids.result()
                )
            elif isinstance(row, CoreVideoRow):
                credited = await CoreVideoAccess.set_video_artists_async(
                    session=session, video_id=row.id, artist_ids=artist_ids.result()
                )
            else:
                credited = await CoreAlbumAccess.set_album_artists_async(
                    session=session, album_id=row.id, artist_ids=artist_ids.result()
                )
            if credited.is_not_ok():
                logger.error(f"Cannot apply reviewed artists. {credited.info()}")
                return credited
        if isinstance(album, str) and isinstance(row, CoreSongRow):
            album_id = await CoreMetadataReviewAccess._album_id_async(
                session=session, name=album, song=row, media=media
            )
            if album_id.is_not_ok():
                return Result(code=album_id.code(), message=album_id.message())
            row.album_id = album_id.result()
        if isinstance(release_date, str) and isinstance(row, CoreAlbumRow):
            row.release_date = release_date
        if isinstance(title, str):
            row.name = title
        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=True)
