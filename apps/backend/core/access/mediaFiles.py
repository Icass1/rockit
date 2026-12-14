"""Stored audio and video files of core songs and videos, and their export tags.

Core records each song's and video's file in storage_object_id. These queries read
only core tables.
"""

from typing import Any

from sqlalchemy import Integer, func, literal, select, union_all, update
from sqlalchemy.dialects.postgresql import aggregate_order_by
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import Select
from sqlalchemy.sql.selectable import Subquery

from core.access.collectionCatalog import collection_catalog
from core.access.db.ormModels.storageObject import StorageObjectRow
from core.access.db.shared_metadata import shared_metadata
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.utils.safeAsyncCall import safe_async
from result import Result, ResultCode


class MediaFiles:
    @staticmethod
    def files() -> Subquery:
        """id, path, name of every song and video that has a stored file."""
        song = shared_metadata.tables["core.song"]
        video = shared_metadata.tables["core.video"]
        storage = StorageObjectRow.__table__
        return union_all(
            select(song.c.id, storage.c.key.label("path"), song.c.name).join(
                storage, storage.c.id == song.c.storage_object_id
            ),
            select(video.c.id, storage.c.key.label("path"), video.c.name).join(
                storage, storage.c.id == video.c.storage_object_id
            ),
        ).subquery("media_files")

    @staticmethod
    def download_metadata(with_images: bool, manageable_provider_ids: list[int]) -> Subquery:
        """id, name, image_id, manageable for download lists.

        A song or video is manageable when its provider can download it again.
        """
        media = shared_metadata.tables["core.media"]
        names = collection_catalog.metadata()
        manageable = media.c.media_type_key.in_(
            [MediaTypeEnum.SONG.value, MediaTypeEnum.VIDEO.value]
        ) & media.c.provider_id.in_(manageable_provider_ids or [-1])
        return (
            select(
                names.c.id,
                names.c.name,
                (names.c.image_id if with_images else literal(None, Integer)).label("image_id"),
                manageable.label("manageable"),
            )
            .join(media, media.c.id == names.c.id)
            .subquery("download_metadata")
        )

    @staticmethod
    def audio_tags(media_ids: list[int]) -> Select[Any]:
        """id, artists, album, album_artists, date, track, disc, isrc, image_id of songs."""
        song = shared_metadata.tables["core.song"]
        album = shared_metadata.tables["core.album"]
        artist = shared_metadata.tables["core.artist"]
        song_artist = shared_metadata.tables["core.song_artist"]
        album_artist = shared_metadata.tables["core.album_artist"]
        artists = (
            select(func.array_agg(aggregate_order_by(artist.c.name, song_artist.c.position)))
            .select_from(song_artist.join(artist, artist.c.id == song_artist.c.artist_id))
            .where(song_artist.c.song_id == song.c.id)
            .correlate(song)
            .scalar_subquery()
        )
        album_artists = (
            select(func.array_agg(aggregate_order_by(artist.c.name, album_artist.c.position)))
            .select_from(album_artist.join(artist, artist.c.id == album_artist.c.artist_id))
            .where(album_artist.c.album_id == album.c.id)
            .correlate(album)
            .scalar_subquery()
        )
        return (
            select(
                song.c.id.label("id"),
                artists.label("artists"),
                album.c.name.label("album"),
                album_artists.label("album_artists"),
                album.c.release_date.label("date"),
                song.c.track_number.label("track"),
                song.c.disc_number.label("disc"),
                song.c.isrc.label("isrc"),
                func.coalesce(song.c.image_id, album.c.image_id).label("image_id"),
            )
            .select_from(song.outerjoin(album, album.c.id == song.c.album_id))
            .where(song.c.id.in_(media_ids))
        )

    @staticmethod
    @safe_async
    async def clear_files_async(session: AsyncSession, media_ids: list[int]) -> Result[list[str]]:
        """Forget the stored files of these songs and videos, returning their paths.

        The caller owns the transaction and tells each provider afterwards.
        """
        files = MediaFiles.files()
        paths = list(
            (await session.execute(select(files.c.path).where(files.c.id.in_(media_ids))))
            .scalars()
            .all()
        )
        for table in (shared_metadata.tables["core.song"], shared_metadata.tables["core.video"]):
            await session.execute(
                update(table).where(table.c.id.in_(media_ids)).values(storage_object_id=None)
            )
        return Result(code=ResultCode.OK, message="OK", result=paths)
