"""Load core songs, videos, stations and artists for responses, in a few batched queries.

Everything here reads core tables, so edits made in core are what users see.
"""

from dataclasses import dataclass, field

from sqlalchemy import ARRAY, Integer, String, any_, literal, select
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.audioLoudnessAccess import STATUS_READY, is_current
from core.access.db.ormModels.album import CoreAlbumRow
from core.access.db.ormModels.album_artist import CoreAlbumArtistRow
from core.access.db.ormModels.artist import CoreArtistRow
from core.access.db.ormModels.audioLoudness import AudioLoudnessRow
from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.provider import ProviderRow
from core.access.db.ormModels.song import CoreSongRow
from core.access.db.ormModels.song_artist import CoreSongArtistRow
from core.access.db.ormModels.station import CoreStationRow
from core.access.db.ormModels.storageObject import StorageObjectRow
from core.access.db.ormModels.video import CoreVideoRow
from core.access.db.ormModels.video_artist import CoreVideoArtistRow
from core.utils.safeAsyncCall import safe_async
from result import Result, ResultCode


@dataclass
class CoreArtistRecord:
    media: CoreMediaRow
    provider_name: str
    artist: CoreArtistRow


@dataclass
class CoreAlbumRecord:
    media: CoreMediaRow
    provider_name: str
    album: CoreAlbumRow
    artists: list[CoreArtistRecord] = field(default_factory=lambda: list[CoreArtistRecord]())


@dataclass
class CoreSongRecord:
    media: CoreMediaRow
    provider_name: str
    song: CoreSongRow
    storage_object: StorageObjectRow | None
    album: CoreAlbumRecord | None
    artists: list[CoreArtistRecord] = field(default_factory=lambda: list[CoreArtistRecord]())
    # Present only when measured for the current file revision.
    loudness: AudioLoudnessRow | None = None


@dataclass
class CoreVideoRecord:
    media: CoreMediaRow
    provider_name: str
    video: CoreVideoRow
    storage_object: StorageObjectRow | None
    artists: list[CoreArtistRecord] = field(default_factory=lambda: list[CoreArtistRecord]())
    # Present only when measured for the current file revision.
    loudness: AudioLoudnessRow | None = None


@dataclass
class CoreStationRecord:
    media: CoreMediaRow
    provider_name: str
    station: CoreStationRow


class CoreMediaReadAccess:
    @staticmethod
    async def _artists_by_id_async(
        session: AsyncSession, artist_ids: set[int]
    ) -> dict[int, CoreArtistRecord]:
        if not artist_ids:
            return {}
        rows = await session.execute(
            select(CoreMediaRow, ProviderRow.name, CoreArtistRow)
            .join(ProviderRow, ProviderRow.id == CoreMediaRow.provider_id)
            .join(CoreArtistRow, CoreArtistRow.id == CoreMediaRow.id)
            .where(CoreMediaRow.id.in_(artist_ids))
        )
        return {
            media.id: CoreArtistRecord(media=media, provider_name=name, artist=artist)
            for media, name, artist in rows.tuples()
        }

    @staticmethod
    async def _albums_by_id_async(
        session: AsyncSession, album_ids: set[int]
    ) -> dict[int, CoreAlbumRecord]:
        if not album_ids:
            return {}
        rows = await session.execute(
            select(CoreMediaRow, ProviderRow.name, CoreAlbumRow)
            .join(ProviderRow, ProviderRow.id == CoreMediaRow.provider_id)
            .join(CoreAlbumRow, CoreAlbumRow.id == CoreMediaRow.id)
            .where(CoreMediaRow.id.in_(album_ids))
        )
        albums = {
            media.id: CoreAlbumRecord(media=media, provider_name=name, album=album)
            for media, name, album in rows.tuples()
        }
        links = list(
            (
                await session.execute(
                    select(CoreAlbumArtistRow)
                    .where(CoreAlbumArtistRow.album_id.in_(album_ids))
                    .order_by(CoreAlbumArtistRow.album_id, CoreAlbumArtistRow.position)
                )
            ).scalars()
        )
        artists = await CoreMediaReadAccess._artists_by_id_async(
            session=session, artist_ids={link.artist_id for link in links}
        )
        for link in links:
            if link.album_id in albums and link.artist_id in artists:
                albums[link.album_id].artists.append(artists[link.artist_id])
        return albums

    @staticmethod
    @safe_async
    async def get_songs_async(
        session: AsyncSession, public_ids: list[str]
    ) -> Result[list[CoreSongRecord]]:
        """Songs with their album, credits, file and loudness. Missing ids are left out."""
        rows = await session.execute(
            select(CoreMediaRow, ProviderRow.name, CoreSongRow, StorageObjectRow, AudioLoudnessRow)
            .join(ProviderRow, ProviderRow.id == CoreMediaRow.provider_id)
            .join(CoreSongRow, CoreSongRow.id == CoreMediaRow.id)
            .outerjoin(StorageObjectRow, StorageObjectRow.id == CoreSongRow.storage_object_id)
            .outerjoin(
                AudioLoudnessRow,
                (AudioLoudnessRow.storage_object_id == StorageObjectRow.id)
                & (AudioLoudnessRow.status == STATUS_READY)
                & is_current(),
            )
            .where(CoreMediaRow.public_id == any_(literal(list(public_ids), ARRAY(String))))
        )
        songs = {
            media.id: CoreSongRecord(
                media=media,
                provider_name=name,
                song=song,
                storage_object=storage,
                album=None,
                loudness=loudness,
            )
            for media, name, song, storage, loudness in rows.tuples()
        }
        albums = await CoreMediaReadAccess._albums_by_id_async(
            session=session,
            album_ids={s.song.album_id for s in songs.values() if s.song.album_id is not None},
        )
        links = list(
            (
                await session.execute(
                    select(CoreSongArtistRow)
                    .where(CoreSongArtistRow.song_id == any_(literal(list(songs), ARRAY(Integer))))
                    .order_by(CoreSongArtistRow.song_id, CoreSongArtistRow.position)
                )
            ).scalars()
        )
        artists = await CoreMediaReadAccess._artists_by_id_async(
            session=session, artist_ids={link.artist_id for link in links}
        )
        for record in songs.values():
            if record.song.album_id is not None:
                record.album = albums.get(record.song.album_id)
        for link in links:
            if link.artist_id in artists:
                songs[link.song_id].artists.append(artists[link.artist_id])
        return Result(code=ResultCode.OK, message="OK", result=list(songs.values()))

    @staticmethod
    @safe_async
    async def get_videos_async(
        session: AsyncSession, public_ids: list[str]
    ) -> Result[list[CoreVideoRecord]]:
        """Videos with their credits, file and loudness. Missing ids are left out."""
        rows = await session.execute(
            select(CoreMediaRow, ProviderRow.name, CoreVideoRow, StorageObjectRow, AudioLoudnessRow)
            .join(ProviderRow, ProviderRow.id == CoreMediaRow.provider_id)
            .join(CoreVideoRow, CoreVideoRow.id == CoreMediaRow.id)
            .outerjoin(StorageObjectRow, StorageObjectRow.id == CoreVideoRow.storage_object_id)
            .outerjoin(
                AudioLoudnessRow,
                (AudioLoudnessRow.storage_object_id == StorageObjectRow.id)
                & (AudioLoudnessRow.status == STATUS_READY)
                & is_current(),
            )
            .where(CoreMediaRow.public_id.in_(public_ids))
        )
        videos = {
            media.id: CoreVideoRecord(
                media=media,
                provider_name=name,
                video=video,
                storage_object=storage,
                loudness=loudness,
            )
            for media, name, video, storage, loudness in rows.tuples()
        }
        links = list(
            (
                await session.execute(
                    select(CoreVideoArtistRow)
                    .where(CoreVideoArtistRow.video_id.in_(videos))
                    .order_by(CoreVideoArtistRow.video_id, CoreVideoArtistRow.position)
                )
            ).scalars()
        )
        artists = await CoreMediaReadAccess._artists_by_id_async(
            session=session, artist_ids={link.artist_id for link in links}
        )
        for link in links:
            if link.artist_id in artists:
                videos[link.video_id].artists.append(artists[link.artist_id])
        return Result(code=ResultCode.OK, message="OK", result=list(videos.values()))

    @staticmethod
    @safe_async
    async def get_stations_async(
        session: AsyncSession, public_ids: list[str]
    ) -> Result[list[CoreStationRecord]]:
        rows = await session.execute(
            select(CoreMediaRow, ProviderRow.name, CoreStationRow)
            .join(ProviderRow, ProviderRow.id == CoreMediaRow.provider_id)
            .join(CoreStationRow, CoreStationRow.id == CoreMediaRow.id)
            .where(CoreMediaRow.public_id.in_(public_ids))
        )
        return Result(
            code=ResultCode.OK,
            message="OK",
            result=[
                CoreStationRecord(media=media, provider_name=name, station=station)
                for media, name, station in rows.tuples()
            ],
        )

    @staticmethod
    @safe_async
    async def get_artists_async(
        session: AsyncSession, public_ids: list[str]
    ) -> Result[list[CoreArtistRecord]]:
        rows = await session.execute(
            select(CoreMediaRow.id).where(CoreMediaRow.public_id.in_(public_ids))
        )
        artists = await CoreMediaReadAccess._artists_by_id_async(
            session=session, artist_ids=set(rows.scalars())
        )
        return Result(code=ResultCode.OK, message="OK", result=list(artists.values()))
