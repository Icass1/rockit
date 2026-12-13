from typing import cast

from sqlalchemy import Table, select
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.media import CoreMediaRow
from core.access.providerMetadataReviewAccess import ProviderMetadataReviewAccess
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.models.metadataReviewTables import MetadataReviewTables
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result, ResultCode
from spotify.access.coreMediaAccess import CoreMediaAccess
from spotify.access.db.associationTables.album_artists import album_artists
from spotify.access.db.associationTables.song_artists import song_artists
from spotify.access.db.ormModels.album import AlbumRow
from spotify.access.db.ormModels.artist import ArtistRow
from spotify.access.db.ormModels.track import TrackRow

logger = getLogger(__name__)


class MetadataReviewAccess:
    @staticmethod
    @safe_async
    async def apply_async(
        session: AsyncSession, public_id: str, changes: dict[str, str]
    ) -> Result[bool]:
        updated = await ProviderMetadataReviewAccess.apply_async(
            session=session,
            public_id=public_id,
            changes=changes,
            tables=MetadataReviewTables(
                media={
                    MediaTypeEnum.SONG.value: cast(Table, TrackRow.__table__),
                    MediaTypeEnum.ALBUM.value: cast(Table, AlbumRow.__table__),
                    MediaTypeEnum.ARTIST.value: cast(Table, ArtistRow.__table__),
                },
                title_columns={
                    MediaTypeEnum.SONG.value: "name",
                    MediaTypeEnum.ALBUM.value: "name",
                    MediaTypeEnum.ARTIST.value: "name",
                },
                artist=cast(Table, ArtistRow.__table__),
                album=cast(Table, AlbumRow.__table__),
                album_title="name",
                artist_links={
                    MediaTypeEnum.SONG.value: (song_artists, "track_id"),
                    MediaTypeEnum.ALBUM.value: (album_artists, "album_id"),
                },
            ),
        )
        if updated.is_not_ok():
            return updated
        media_id = await session.scalar(
            select(CoreMediaRow.id).where(CoreMediaRow.public_id == public_id)
        )
        if media_id is None:
            logger.error("Reviewed media disappeared before core update")
            return Result(code=ResultCode.NOT_FOUND, message="Media not found")
        core_update = await CoreMediaAccess.update_async(session=session, media_ids=[media_id])
        if core_update.is_not_ok():
            logger.error("Cannot update core media: %s", core_update.info())
            return Result[bool].from_result(core_update)
        return updated
