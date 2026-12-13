"""Assemble browse responses from core data without activating a provider."""

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.catalogAccess import CatalogAccess
from core.access.db.ormModels.storageObject import StorageObjectRow
from core.enums.playlistContributorRoleEnum import PlaylistContributorRoleEnum
from core.framework.models.catalog import CatalogBatch
from core.framework.storage import Storage
from core.responses.baseAlbumWithoutSongsResponse import BaseAlbumWithoutSongsResponse
from core.responses.baseAlbumWithSongsResponse import BaseAlbumWithSongsResponse
from core.responses.baseArtistResponse import BaseArtistResponse
from core.responses.basePlaylistWithMediasResponse import BasePlaylistWithMediasResponse
from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from core.responses.baseStationResponse import BaseStationResponse
from core.responses.baseVideoResponse import BaseVideoResponse
from core.types.playlistContributor import PlaylistContributor
from logger import getLogger
from result import Result

logger = getLogger(__name__)
CatalogResponse = (
    BaseSongWithAlbumResponse
    | BaseVideoResponse
    | BaseAlbumWithSongsResponse
    | BasePlaylistWithMediasResponse
    | BaseArtistResponse
    | BaseStationResponse
)


class Catalog:
    @staticmethod
    def object_url(row: dict[str, Any] | None) -> str:
        if row is None:
            return ""
        return (
            Storage.get_public_url(
                storage_object=StorageObjectRow(bucket=row["bucket"], key=row["key"])
            )
            or ""
        )

    @staticmethod
    def image(batch: CatalogBatch, image_id: int | None) -> tuple[str, str]:
        if image_id is None:
            return "", ""
        cached = batch.image_urls.get(image_id)
        if cached is not None:
            return cached
        image = batch.images.get(image_id)
        value = (Catalog.object_url(row=image), image["dominant_color"] if image else "")
        batch.image_urls[image_id] = value
        return value

    @staticmethod
    def artists(batch: CatalogBatch, media_id: int) -> list[BaseArtistResponse]:
        return [
            BaseArtistResponse(
                provider=credit["provider_name"],
                publicId=credit["public_id"] or "",
                url=f"/artist/{credit['public_id']}" if credit["public_id"] else "",
                providerUrl=credit["provider_url"],
                name=credit["name"],
                imageUrl=Catalog.image(batch=batch, image_id=credit["image_id"])[0],
                dominantColor=Catalog.image(batch=batch, image_id=credit["image_id"])[1],
            )
            for credit in batch.credits.get(media_id, [])
        ]

    @staticmethod
    def build(batch: CatalogBatch) -> dict[str, CatalogResponse]:
        result: dict[str, CatalogResponse] = {}
        albums: dict[int, BaseAlbumWithoutSongsResponse] = {}
        # Build albums first; a song uses only its album's basic fields.
        for row in batch.media.values():
            if row["media_type_key"] == 2:
                url, color = Catalog.image(batch=batch, image_id=row["image_id"])
                album = BaseAlbumWithoutSongsResponse(
                    provider=row["provider_name"],
                    publicId=row["public_id"],
                    providerUrl=row["provider_url"],
                    url=f"/album/{row['public_id']}",
                    name=row["name"],
                    genre=row["reviewed_genre"],
                    artists=Catalog.artists(batch=batch, media_id=row["id"]),
                    releaseDate=row["release_date"] or "",
                    imageUrl=url,
                    dominantColor=color,
                    undownloadedCount=row["undownloaded_count"],
                )
                albums[row["id"]] = album
                result[row["public_id"]] = BaseAlbumWithSongsResponse(
                    **album.model_dump(), songs=[]
                )
        for row in batch.media.values():
            kind = row["media_type_key"]
            if kind == 2:
                continue
            image_url, color = Catalog.image(batch=batch, image_id=row["image_id"])
            common = dict(
                provider=row["provider_name"],
                publicId=row["public_id"],
                providerUrl=row["provider_url"],
                name=row["name"],
                imageUrl=image_url,
            )
            if kind in (4, 5):
                storage_id = row["storage_object_id"]
                file_url = Catalog.object_url(row=batch.files.get(storage_id)) if storage_id else ""
                playable = dict(
                    **common,
                    genre=row["reviewed_genre"],
                    artists=Catalog.artists(batch=batch, media_id=row["id"]),
                    dominantColor=color,
                    audioUrl=file_url or None,
                    downloaded=bool(file_url),
                    duration_ms=row["duration_ms"],
                )
                if kind == 4:
                    album = albums.get(row["album_id"])
                    if album is None:
                        # Uploaded standalone tracks have no album identity.
                        album = BaseAlbumWithoutSongsResponse(
                            provider=row["provider_name"],
                            publicId="",
                            url="",
                            providerUrl="",
                            name="",
                            artists=[],
                            releaseDate="",
                            imageUrl=image_url,
                            dominantColor=color,
                        )
                    result[row["public_id"]] = BaseSongWithAlbumResponse(
                        **playable,
                        album=album,
                        explicit=row["is_explicit"],
                        explicitSource=row["explicit_source"],
                        discNumber=row["disc_number"],
                        trackNumber=row["track_number"],
                    )
                else:
                    playable["audioUrl"] = None
                    result[row["public_id"]] = BaseVideoResponse(
                        **playable, videoUrl=file_url or None
                    )
            elif kind == 3:
                owner_image, owner_color = Catalog.image(
                    batch=batch, image_id=row["owner_image_id"]
                )
                owner_public_id = row["owner_public_id"] or ""
                owner = BaseArtistResponse(
                    provider="Core" if owner_public_id else row["provider_name"],
                    publicId=owner_public_id,
                    url=f"/user/{owner_public_id}" if owner_public_id else "",
                    providerUrl="",
                    name=row["owner_username"] or row["owner_name"] or "",
                    imageUrl=owner_image,
                    dominantColor=owner_color,
                )
                contributors = [
                    PlaylistContributor(
                        userPublicId=c["public_id"],
                        username=c["username"],
                        role=PlaylistContributorRoleEnum(c["role_key"]),
                    )
                    for c in row.get("contributors", [])
                ]
                result[row["public_id"]] = BasePlaylistWithMediasResponse(
                    **common,
                    url=f"/playlist/{row['public_id']}",
                    description=row["description"],
                    contributors=contributors,
                    owner=owner,
                    medias=[],
                )
            elif kind == 1:
                result[row["public_id"]] = BaseArtistResponse(
                    **common,
                    genre=row["reviewed_genre"],
                    dominantColor=color,
                    url=f"/artist/{row['public_id']}",
                )
            elif kind == 6:
                station_common: dict[str, Any] = {
                    **common,
                    "providerUrl": row["provider_url"] or f"/radio/station/{row['public_id']}",
                    "imageUrl": row["station_image_url"] or image_url,
                }
                result[row["public_id"]] = BaseStationResponse(
                    **station_common,
                    streamUrl=row["stream_url"],
                    country=row["country"],
                    countryCode=row["country_code"],
                    codec=row["codec"],
                    bitrate=row["bitrate"],
                    tags=row["tags"],
                    homepage=row["homepage"],
                    geoLat=row["geo_lat"],
                    geoLong=row["geo_long"],
                )
        return result

    @staticmethod
    async def summaries_async(
        session: AsyncSession, public_ids: list[str], user_id: int = 0
    ) -> Result[dict[str, CatalogResponse]]:
        """Build authorized summaries from one core catalog batch."""
        fetched = await CatalogAccess.read_async(
            session=session, public_ids=public_ids, user_id=user_id
        )
        if fetched.is_not_ok():
            logger.error("Core catalog read failed: %s", fetched.info())
            return Result[dict[str, CatalogResponse]].from_result(fetched)
        items = Catalog.build(batch=fetched.result())
        return Result[dict[str, CatalogResponse]].ok(
            {public_id: items[public_id] for public_id in public_ids if public_id in items}
        )
