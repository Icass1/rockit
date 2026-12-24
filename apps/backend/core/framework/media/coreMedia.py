"""Build song, video, station and artist responses from core.

Core holds the editable copy of every media item, so responses show the names,
credits and artwork as edited in core, whatever the provider stored originally.
Results keep the order of the requested public ids; unknown ids are left out.
"""

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.coreMediaReadAccess import (
    CoreAlbumRecord,
    CoreArtistRecord,
    CoreMediaReadAccess,
    CoreSongRecord,
    CoreStationRecord,
    CoreVideoRecord,
)
from core.access.db.ormModels.image import ImageRow
from core.access.imageAccess import ImageAccess
from core.framework.media.image import Image
from core.framework.storage import Storage
from core.responses.audioLoudnessResponse import AudioLoudnessResponse
from core.responses.baseAlbumWithoutSongsResponse import BaseAlbumWithoutSongsResponse
from core.responses.baseArtistResponse import BaseArtistResponse
from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from core.responses.baseStationResponse import BaseStationResponse
from core.responses.baseVideoResponse import BaseVideoResponse
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class _Images:
    """Image URLs and colours of one response batch, loaded together."""

    def __init__(self, images: dict[int, ImageRow], urls: dict[int, str]) -> None:
        self._images = images
        self._urls = urls

    @staticmethod
    async def load_async(session: AsyncSession, image_ids: set[int | None]) -> Result["_Images"]:
        ids = [image_id for image_id in image_ids if image_id is not None]
        if not ids:
            return Result(code=ResultCode.OK, message="OK", result=_Images({}, {}))
        images = await ImageAccess.get_images_by_ids_async(session=session, ids=ids)
        if images.is_not_ok():
            logger.error(f"Could not load response images. {images.info()}")
            return Result(code=images.code(), message=images.message())
        urls = await Image.get_internal_image_urls_async(images=list(images.result().values()))
        if urls.is_not_ok():
            logger.error(f"Could not resolve response image URLs. {urls.info()}")
            return Result(code=urls.code(), message=urls.message())
        return Result(
            code=ResultCode.OK, message="OK", result=_Images(images.result(), urls.result())
        )

    def url(self, image_id: int | None) -> str:
        return self._urls.get(image_id, "") if image_id is not None else ""

    def color(self, image_id: int | None) -> str:
        image = self._images.get(image_id) if image_id is not None else None
        return image.dominant_color if image is not None else ""


class CoreMedia:
    @staticmethod
    def _order[T](items: dict[str, T], public_ids: list[str]) -> list[T]:
        return [items[public_id] for public_id in public_ids if public_id in items]

    @staticmethod
    def _artist(record: CoreArtistRecord, images: _Images) -> BaseArtistResponse:
        public_id = record.media.public_id
        return BaseArtistResponse(
            provider=record.provider_name,
            publicId=public_id,
            url=f"/artist/{public_id}",
            providerUrl=record.media.provider_url,
            name=record.artist.name,
            imageUrl=images.url(record.artist.image_id),
            dominantColor=images.color(record.artist.image_id),
        )

    @staticmethod
    def _album(record: CoreAlbumRecord | None, images: _Images) -> BaseAlbumWithoutSongsResponse:
        if record is None:
            # A song without an album, such as a single upload.
            return BaseAlbumWithoutSongsResponse(
                provider="",
                publicId="",
                url="",
                providerUrl="",
                name="",
                artists=[],
                releaseDate="",
                imageUrl="",
                dominantColor="",
            )
        public_id = record.media.public_id
        return BaseAlbumWithoutSongsResponse(
            provider=record.provider_name,
            publicId=public_id,
            url=f"/album/{public_id}",
            providerUrl=record.media.provider_url,
            name=record.album.name,
            artists=[CoreMedia._artist(artist, images) for artist in record.artists],
            releaseDate=record.album.release_date or "",
            imageUrl=images.url(record.album.image_id),
            dominantColor=images.color(record.album.image_id),
        )

    @staticmethod
    def _song(record: CoreSongRecord, images: _Images) -> BaseSongWithAlbumResponse:
        album = CoreMedia._album(record.album, images)
        # A song without its own image shows its album's image.
        image_id = record.song.image_id
        if image_id is None and record.album is not None:
            image_id = record.album.album.image_id
        return BaseSongWithAlbumResponse(
            explicit=record.media.is_explicit,
            explicitSource=record.media.explicit_source,
            provider=record.provider_name,
            publicId=record.media.public_id,
            providerUrl=record.media.provider_url,
            name=record.song.name,
            artists=[CoreMedia._artist(artist, images) for artist in record.artists]
            or list(album.artists),
            audioUrl=Storage.get_public_url(record.storage_object),
            downloaded=record.storage_object is not None,
            imageUrl=images.url(image_id),
            dominantColor=images.color(image_id),
            duration_ms=record.song.duration_ms,
            discNumber=record.song.disc_number,
            trackNumber=record.song.track_number,
            loudness=CoreMedia._loudness(record),
            album=album,
        )

    @staticmethod
    def _loudness(record: CoreSongRecord | CoreVideoRecord) -> AudioLoudnessResponse | None:
        loudness = record.loudness
        if loudness is None or loudness.integrated_lufs is None or loudness.true_peak_dbtp is None:
            return None
        return AudioLoudnessResponse(
            integratedLufs=loudness.integrated_lufs, truePeakDbtp=loudness.true_peak_dbtp
        )

    @staticmethod
    def _video(record: CoreVideoRecord, images: _Images) -> BaseVideoResponse:
        return BaseVideoResponse(
            provider=record.provider_name,
            publicId=record.media.public_id,
            providerUrl=record.media.provider_url,
            name=record.video.name,
            videoUrl=Storage.get_public_url(record.storage_object),
            audioUrl=None,
            imageUrl=images.url(record.video.image_id),
            dominantColor=images.color(record.video.image_id),
            # The duration measured from the downloaded file wins over the listed one.
            duration_ms=record.video.real_duration_ms or record.video.duration_ms,
            artists=[CoreMedia._artist(artist, images) for artist in record.artists],
            downloaded=record.storage_object is not None,
            loudness=CoreMedia._loudness(record),
            aspectRatio=record.video.aspect_ratio,
        )

    @staticmethod
    def _station(record: CoreStationRecord) -> BaseStationResponse:
        public_id = record.media.public_id
        station = record.station
        return BaseStationResponse(
            provider=record.provider_name,
            publicId=public_id,
            providerUrl=f"/radio/station/{public_id}",
            name=station.name,
            imageUrl=station.image_url or "",
            streamUrl=station.stream_url,
            country=station.country,
            countryCode=station.country_code,
            codec=station.codec,
            bitrate=station.bitrate,
            tags=station.tags,
            homepage=station.homepage,
            geoLat=station.geo_lat,
            geoLong=station.geo_long,
        )

    @staticmethod
    async def get_songs_async(
        session: AsyncSession, public_ids: list[str]
    ) -> Result[list[BaseSongWithAlbumResponse]]:
        records = await CoreMediaReadAccess.get_songs_async(session=session, public_ids=public_ids)
        if records.is_not_ok():
            logger.error(f"Could not load core songs. {records.info()}")
            return Result(code=records.code(), message=records.message())
        image_ids: set[int | None] = set()
        for record in records.result():
            image_ids.add(record.song.image_id)
            image_ids.update(artist.artist.image_id for artist in record.artists)
            if record.album is not None:
                image_ids.add(record.album.album.image_id)
                image_ids.update(artist.artist.image_id for artist in record.album.artists)
        images = await _Images.load_async(session=session, image_ids=image_ids)
        if images.is_not_ok():
            return Result(code=images.code(), message=images.message())
        songs = {r.media.public_id: CoreMedia._song(r, images.result()) for r in records.result()}
        return Result(code=ResultCode.OK, message="OK", result=CoreMedia._order(songs, public_ids))

    @staticmethod
    async def get_videos_async(
        session: AsyncSession, public_ids: list[str]
    ) -> Result[list[BaseVideoResponse]]:
        records = await CoreMediaReadAccess.get_videos_async(session=session, public_ids=public_ids)
        if records.is_not_ok():
            logger.error(f"Could not load core videos. {records.info()}")
            return Result(code=records.code(), message=records.message())
        image_ids: set[int | None] = set()
        for record in records.result():
            image_ids.add(record.video.image_id)
            image_ids.update(artist.artist.image_id for artist in record.artists)
        images = await _Images.load_async(session=session, image_ids=image_ids)
        if images.is_not_ok():
            return Result(code=images.code(), message=images.message())
        videos = {r.media.public_id: CoreMedia._video(r, images.result()) for r in records.result()}
        return Result(code=ResultCode.OK, message="OK", result=CoreMedia._order(videos, public_ids))

    @staticmethod
    async def get_stations_async(
        session: AsyncSession, public_ids: list[str]
    ) -> Result[list[BaseStationResponse]]:
        records = await CoreMediaReadAccess.get_stations_async(
            session=session, public_ids=public_ids
        )
        if records.is_not_ok():
            logger.error(f"Could not load core stations. {records.info()}")
            return Result(code=records.code(), message=records.message())
        stations = {r.media.public_id: CoreMedia._station(r) for r in records.result()}
        return Result(
            code=ResultCode.OK, message="OK", result=CoreMedia._order(stations, public_ids)
        )

    @staticmethod
    async def get_artists_async(
        session: AsyncSession, public_ids: list[str]
    ) -> Result[list[BaseArtistResponse]]:
        records = await CoreMediaReadAccess.get_artists_async(
            session=session, public_ids=public_ids
        )
        if records.is_not_ok():
            logger.error(f"Could not load core artists. {records.info()}")
            return Result(code=records.code(), message=records.message())
        images = await _Images.load_async(
            session=session, image_ids={r.artist.image_id for r in records.result()}
        )
        if images.is_not_ok():
            return Result(code=images.code(), message=images.message())
        artists = {
            r.media.public_id: CoreMedia._artist(r, images.result()) for r in records.result()
        }
        return Result(
            code=ResultCode.OK, message="OK", result=CoreMedia._order(artists, public_ids)
        )
