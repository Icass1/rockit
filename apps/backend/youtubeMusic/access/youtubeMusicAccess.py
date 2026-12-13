from datetime import UTC, datetime
from typing import TYPE_CHECKING, cast

from sqlalchemy import Result as DBResult
from sqlalchemy import Select, and_, func, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from core.access.coreAlbumAccess import CoreAlbumAccess
from core.access.coreArtistAccess import CoreArtistAccess, NewCoreArtist
from core.access.corePlaylistAccess import CorePlaylistAccess, NewCorePlaylistEntry
from core.access.coreSongAccess import CoreSongAccess
from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.storageObject import StorageObjectRow
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.framework.models.localSong import LocalSong
from core.utils.safeAsyncCall import safe_async
from core.utils.timeIt import time_it
from logger import getLogger
from result import Result, ResultCode
from youtubeMusic.access.db.associationTables.track_album_artists import (
    album_artists,
    track_artists,
)
from youtubeMusic.access.db.ormModels.album import AlbumRow
from youtubeMusic.access.db.ormModels.artist import ArtistRow
from youtubeMusic.access.db.ormModels.playlist import PlaylistRow
from youtubeMusic.access.db.ormModels.playlist_track import PlaylistTrackRow
from youtubeMusic.access.db.ormModels.track import TrackRow
from youtubeMusic.framework.models.playlistTrackLink import PlaylistTrackLink

if TYPE_CHECKING:
    from youtubeMusic.utils.youtubeMusicApi import (
        YoutubeMusicAlbum,
        YoutubeMusicArtist,
        YoutubeMusicPlaylist,
        YoutubeMusicTrack,
    )

logger = getLogger(__name__)


class YoutubeMusicAccess:
    @staticmethod
    @safe_async
    async def find_local_songs_async(
        session: AsyncSession, titles: list[str]
    ) -> Result[list[LocalSong]]:
        """Batch-read downloaded YouTube Music metadata for local search matching."""
        if not titles:
            return Result(code=ResultCode.OK, message="OK", result=[])
        rows = (
            await session.execute(
                select(CoreMediaRow.public_id, TrackRow.title, StorageObjectRow.key, ArtistRow.name)
                .select_from(TrackRow)
                .join(CoreMediaRow, CoreMediaRow.id == TrackRow.id)
                .join(StorageObjectRow, StorageObjectRow.id == TrackRow.storage_object_id)
                .join(track_artists, track_artists.c.track_id == TrackRow.id)
                .join(ArtistRow, ArtistRow.id == track_artists.c.artist_id)
                .where(
                    func.lower(
                        func.regexp_replace(func.trim(TrackRow.title), r"\s+", " ", "g")
                    ).in_(titles),
                    StorageObjectRow.key != "",
                )
                .limit(1001)
            )
        ).all()
        if len(rows) > 1000:
            logger.warning(
                "Too many YouTube Music local candidates; keeping explicit source selection"
            )
            return Result(code=ResultCode.OK, message="OK", result=[])
        songs: dict[str, LocalSong] = {}
        for public_id, name, path, artist_name in rows:
            if not path:
                continue
            if public_id not in songs:
                songs[public_id] = LocalSong(
                    public_id=public_id, name=name, artists=[], storage_key=path
                )
            songs[public_id].artists.append(artist_name)
        return Result(code=ResultCode.OK, message="OK", result=list(songs.values()))

    @staticmethod
    async def get_audio_key_async(session: AsyncSession, media_id: int) -> Result[str | None]:
        """Get a downloaded track's S3 key for local audio analysis."""
        stmt: Select[tuple[TrackRow]] = (
            select(TrackRow)
            .where(TrackRow.id == media_id)
            .options(selectinload(TrackRow.storage_object))
        )
        result: DBResult[tuple[TrackRow]] = await session.execute(stmt)
        track: TrackRow | None = result.scalar_one_or_none()
        if track is None:
            logger.warning("Track %s not found for audio analysis", media_id)
            return Result(code=ResultCode.NOT_FOUND, message="Track not found")
        storage_object = track.storage_object
        return Result(
            code=ResultCode.OK,
            message="OK",
            result=storage_object.key if storage_object is not None else None,
        )

    @staticmethod
    @safe_async
    async def get_track_youtube_id_from_public_id_async(
        session: AsyncSession,
        public_id: str,
    ) -> Result[str]:
        stmt: Select[tuple[TrackRow]] = (
            select(TrackRow)
            .join(
                CoreMediaRow,
                and_(
                    CoreMediaRow.id == TrackRow.id,
                    CoreMediaRow.media_type_key == MediaTypeEnum.SONG.value,
                ),
            )
            .where(CoreMediaRow.public_id == public_id)
        )
        result: DBResult[tuple[TrackRow]] = await session.execute(stmt)
        track: TrackRow | None = result.scalar_one_or_none()

        if not track:
            logger.error("Track not found")
            return Result(code=ResultCode.NOT_FOUND, message="Track not found")

        return Result(code=ResultCode.OK, message="OK", result=track.youtube_id)

    @staticmethod
    @safe_async
    @time_it
    async def get_track_by_public_id_async(
        session: AsyncSession,
        public_id: str,
    ) -> Result[TrackRow]:
        stmt: Select[tuple[TrackRow]] = (
            select(TrackRow)
            .join(
                CoreMediaRow,
                and_(
                    CoreMediaRow.id == TrackRow.id,
                    CoreMediaRow.media_type_key == MediaTypeEnum.SONG.value,
                ),
            )
            .where(CoreMediaRow.public_id == public_id)
            .options(
                selectinload(TrackRow.album).selectinload(AlbumRow.core_album),
                selectinload(TrackRow.image),
                selectinload(TrackRow.core_song),
            )
        )
        result: DBResult[tuple[TrackRow]] = await session.execute(stmt)
        track: TrackRow | None = result.scalar_one_or_none()

        if not track:
            logger.error("Track not found")
            return Result(code=ResultCode.NOT_FOUND, message="Track not found")

        return Result(code=ResultCode.OK, message="OK", result=track)

    @staticmethod
    @safe_async
    async def get_track_by_youtube_id_async(
        session: AsyncSession,
        youtube_id: str,
    ) -> Result[TrackRow]:
        stmt: Select[tuple[TrackRow]] = (
            select(TrackRow)
            .where(TrackRow.youtube_id == youtube_id)
            .options(
                selectinload(TrackRow.album).selectinload(AlbumRow.core_album),
                selectinload(TrackRow.image),
                selectinload(TrackRow.core_song),
            )
        )
        result: DBResult[tuple[TrackRow]] = await session.execute(stmt)
        track: TrackRow | None = result.scalar_one_or_none()

        if not track:
            logger.warning(f"Track {youtube_id} not found")
            return Result(code=ResultCode.NOT_FOUND, message=f"Track {youtube_id} not found")

        return Result(code=ResultCode.OK, message="OK", result=track)

    @staticmethod
    @safe_async
    async def get_album_by_youtube_id_async(
        session: AsyncSession,
        youtube_id: str,
    ) -> Result[AlbumRow]:
        stmt: Select[tuple[AlbumRow]] = select(AlbumRow).where(AlbumRow.youtube_id == youtube_id)
        result: DBResult[tuple[AlbumRow]] = await session.execute(stmt)
        album: AlbumRow | None = result.scalar_one_or_none()

        if not album:
            logger.error(f"Album {youtube_id} not found")
            return Result(code=ResultCode.NOT_FOUND, message=f"Album {youtube_id} not found")

        return Result(code=ResultCode.OK, message="OK", result=album)

    @staticmethod
    @safe_async
    async def get_artist_by_youtube_id_async(
        session: AsyncSession,
        youtube_id: str,
    ) -> Result[ArtistRow]:
        stmt: Select[tuple[ArtistRow]] = select(ArtistRow).where(ArtistRow.youtube_id == youtube_id)
        result: DBResult[tuple[ArtistRow]] = await session.execute(stmt)
        artist: ArtistRow | None = result.scalar_one_or_none()

        if not artist:
            logger.error("Artist not found")
            return Result(code=ResultCode.NOT_FOUND, message="Artist not found")

        return Result(code=ResultCode.OK, message="OK", result=artist)

    @staticmethod
    @safe_async
    @time_it
    async def get_album_youtube_id_from_public_id_async(
        session: AsyncSession,
        public_id: str,
    ) -> Result[str]:
        stmt: Select[tuple[AlbumRow]] = (
            select(AlbumRow)
            .join(
                CoreMediaRow,
                and_(
                    CoreMediaRow.id == AlbumRow.id,
                    CoreMediaRow.media_type_key == MediaTypeEnum.ALBUM.value,
                ),
            )
            .where(CoreMediaRow.public_id == public_id)
        )
        result: DBResult[tuple[AlbumRow]] = await session.execute(stmt)
        album: AlbumRow | None = result.scalar_one_or_none()

        if not album:
            logger.error("Album not found")
            return Result(code=ResultCode.NOT_FOUND, message="Album not found")

        return Result(code=ResultCode.OK, message="OK", result=album.youtube_id)

    @staticmethod
    @safe_async
    async def get_artist_youtube_id_from_public_id_async(
        session: AsyncSession,
        public_id: str,
    ) -> Result[str]:
        stmt: Select[tuple[ArtistRow]] = (
            select(ArtistRow)
            .join(
                CoreMediaRow,
                and_(
                    CoreMediaRow.id == ArtistRow.id,
                    CoreMediaRow.media_type_key == MediaTypeEnum.ARTIST.value,
                ),
            )
            .where(CoreMediaRow.public_id == public_id)
        )
        result: DBResult[tuple[ArtistRow]] = await session.execute(stmt)
        artist: ArtistRow | None = result.scalar_one_or_none()

        if not artist:
            logger.error("Artist not found")
            return Result(code=ResultCode.NOT_FOUND, message="Artist not found")

        return Result(code=ResultCode.OK, message="OK", result=artist.youtube_id)

    @staticmethod
    @safe_async
    async def get_tracks_from_album_id_async(
        session: AsyncSession,
        album_id: int,
    ) -> Result[list[TrackRow]]:
        stmt: Select[tuple[TrackRow]] = (
            select(TrackRow)
            .where(TrackRow.album_id == album_id)
            .order_by(TrackRow.disc_number, TrackRow.track_number)
        )
        result: DBResult[tuple[TrackRow]] = await session.execute(stmt)
        tracks_list: list[TrackRow] = cast(list[TrackRow], result.scalars().all())

        if not tracks_list:
            logger.error(f"No tracks found for album id {album_id}")
            return Result(
                code=ResultCode.NOT_FOUND,
                message="No tracks found for this album.",
            )

        return Result(code=ResultCode.OK, message="OK", result=tracks_list)

    @staticmethod
    @safe_async
    @time_it
    async def get_artists_from_track_async(
        session: AsyncSession,
        track: TrackRow,
    ) -> Result[list[ArtistRow]]:
        stmt: Select[tuple[ArtistRow]] = select(ArtistRow).where(
            ArtistRow.tracks.any(TrackRow.id == track.id)
        )
        result = await session.execute(stmt)
        artists: list[ArtistRow] = cast(list[ArtistRow], result.scalars().all())

        if not artists:
            logger.warning(f"Artists not found from track row {track.id}.")
            return Result(
                code=ResultCode.NOT_FOUND,
                message=f"Error getting artists from track row. {track.id}",
            )

        return Result(code=ResultCode.OK, message="OK", result=artists)

    @staticmethod
    @safe_async
    async def get_artists_from_album_async(
        session: AsyncSession,
        album: AlbumRow,
    ) -> Result[list[ArtistRow]]:
        stmt: Select[tuple[ArtistRow]] = select(ArtistRow).where(
            ArtistRow.albums.any(AlbumRow.id == album.id)
        )
        result = await session.execute(stmt)
        artists: list[ArtistRow] = cast(list[ArtistRow], result.scalars().all())

        return Result(code=ResultCode.OK, message="OK", result=artists)

    @staticmethod
    @safe_async
    async def get_tracks_from_artist_id_async(
        session: AsyncSession,
        artist_id: int,
    ) -> Result[list[TrackRow]]:
        stmt: Select[tuple[TrackRow]] = (
            select(TrackRow)
            .where(TrackRow.artists.any(ArtistRow.id == artist_id))
            .options(
                selectinload(TrackRow.album).selectinload(AlbumRow.core_album),
                selectinload(TrackRow.image),
                selectinload(TrackRow.core_song),
            )
        )
        result: DBResult[tuple[TrackRow]] = await session.execute(stmt)
        tracks_list: list[TrackRow] = cast(list[TrackRow], result.scalars().all())

        if not tracks_list:
            logger.error(f"No tracks found for artist id {artist_id}")
            return Result(
                code=ResultCode.NOT_FOUND,
                message="No tracks found for this artist.",
            )

        return Result(code=ResultCode.OK, message="OK", result=tracks_list)

    @staticmethod
    @safe_async
    async def get_playlist_youtube_id_from_public_id_async(
        session: AsyncSession,
        public_id: str,
    ) -> Result[str]:
        stmt: Select[tuple[PlaylistRow]] = (
            select(PlaylistRow)
            .join(
                CoreMediaRow,
                and_(
                    CoreMediaRow.id == PlaylistRow.id,
                    CoreMediaRow.media_type_key == MediaTypeEnum.PLAYLIST.value,
                ),
            )
            .where(CoreMediaRow.public_id == public_id)
        )
        result: DBResult[tuple[PlaylistRow]] = await session.execute(stmt)
        playlist: PlaylistRow | None = result.scalar_one_or_none()

        if not playlist:
            logger.error("Playlist not found")
            return Result(code=ResultCode.NOT_FOUND, message="Playlist not found")

        return Result(code=ResultCode.OK, message="OK", result=playlist.youtube_id)

    @staticmethod
    @safe_async
    async def get_playlist_by_youtube_id_async(
        session: AsyncSession,
        youtube_id: str,
    ) -> Result[PlaylistRow]:
        stmt: Select[tuple[PlaylistRow]] = select(PlaylistRow).where(
            PlaylistRow.youtube_id == youtube_id
        )
        result: DBResult[tuple[PlaylistRow]] = await session.execute(stmt)
        playlist: PlaylistRow | None = result.scalar_one_or_none()

        if not playlist:
            logger.error("Playlist not found")
            return Result(code=ResultCode.NOT_FOUND, message="Playlist not found")

        return Result(code=ResultCode.OK, message="OK", result=playlist)

    @staticmethod
    @safe_async
    async def update_track_path_async(
        session: AsyncSession,
        track_id: int,
        storage_object_id: int | None,
    ) -> ResultCode:
        stmt: Select[tuple[TrackRow]] = select(TrackRow).where(TrackRow.id == track_id)
        result: DBResult[tuple[TrackRow]] = await session.execute(stmt)
        track_row: TrackRow | None = result.scalar_one_or_none()
        if not track_row:
            logger.warning(f"Could not find track {track_id} to update path")
            return ResultCode(
                code=ResultCode.NOT_FOUND,
                message=f"Track {track_id} not found",
            )
        track_row.storage_object_id = storage_object_id
        core_result = await CoreSongAccess.set_song_file_async(
            session=session, song_id=track_id, storage_object_id=storage_object_id
        )
        if core_result.is_not_ok():
            logger.error(f"Failed to record the track file in core. {core_result.info()}")
            return core_result
        await session.flush()
        return ResultCode(code=ResultCode.OK, message="OK")

    @staticmethod
    @safe_async
    async def get_playlist_track_links_async(
        session: AsyncSession,
        playlist_id: int,
    ) -> Result[list[PlaylistTrackLink]]:
        stmt: Select[tuple[PlaylistTrackRow]] = select(PlaylistTrackRow).where(
            PlaylistTrackRow.playlist_id == playlist_id
        )
        result: DBResult[tuple[PlaylistTrackRow]] = await session.execute(stmt)
        playlist_track_rows: list[PlaylistTrackRow] = cast(
            list[PlaylistTrackRow], result.scalars().all()
        )

        track_links: list[PlaylistTrackLink] = []
        for ptr in playlist_track_rows:
            track_stmt = (
                select(TrackRow)
                .where(TrackRow.id == ptr.song_id)
                .options(
                    selectinload(TrackRow.album).selectinload(AlbumRow.core_album),
                    selectinload(TrackRow.image),
                    selectinload(TrackRow.core_song),
                )
            )
            track_result = await session.execute(track_stmt)
            track: TrackRow | None = track_result.scalar_one_or_none()
            if track:
                track_links.append(PlaylistTrackLink(playlist_track=ptr, track=track))

        return Result(code=ResultCode.OK, message="OK", result=track_links)

    @staticmethod
    def _artist_ids_by_name(names: list[str], artist_map: dict[str, ArtistRow]) -> list[int]:
        """Artist ids for the credited names, in credit order."""
        by_name = {artist.name: artist.id for artist in artist_map.values()}
        return [by_name[name] for name in names if name in by_name]

    @staticmethod
    @safe_async
    async def get_or_create_artist_with_image_id_async(
        session: AsyncSession,
        raw: "YoutubeMusicArtist",
        provider_id: int,
        image_id: int,
    ) -> Result[ArtistRow]:
        stmt = select(ArtistRow).where(ArtistRow.youtube_id == raw.youtube_id)
        result = await session.execute(stmt)
        existing: ArtistRow | None = result.scalar_one_or_none()
        if existing:
            return Result(code=ResultCode.OK, message="OK", result=existing)

        a_result_core = await CoreArtistAccess.create_artist_async(
            session=session,
            provider_id=provider_id,
            provider_url=f"https://music.youtube.com/channel/{raw.youtube_id}",
            name=raw.name,
            image_id=image_id,
        )
        if a_result_core.is_not_ok():
            logger.error(f"Failed to create the core artist. {a_result_core.info()}")
            return Result(code=a_result_core.code(), message=a_result_core.message())

        artist_row = ArtistRow(
            id=a_result_core.result().id,
            youtube_id=raw.youtube_id,
            name=raw.name,
            image_id=image_id,
        )
        session.add(artist_row)
        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=artist_row)

    @staticmethod
    @safe_async
    async def get_or_create_track_artists_async(
        session: AsyncSession, names: list[str], provider_id: int, image_id: int
    ) -> Result[dict[str, ArtistRow]]:
        """Create missing collaborator identities in a batch, without new image downloads."""
        identities = {name: f"artist-{name}" for name in names if name.strip()}
        if not identities:
            return Result(code=ResultCode.OK, message="OK", result={})
        result = await session.execute(
            select(ArtistRow).where(ArtistRow.youtube_id.in_(list(identities.values())))
        )
        existing = {artist.youtube_id: artist for artist in result.scalars().all()}
        missing = [name for name, identity in identities.items() if identity not in existing]
        if missing:
            # Collaborators only known by name have no YouTube Music page to link to.
            a_result_core = await CoreArtistAccess.create_artists_async(
                session=session,
                provider_id=provider_id,
                artists=[
                    NewCoreArtist(name=name, image_id=image_id, provider_url="") for name in missing
                ],
            )
            if a_result_core.is_not_ok():
                logger.error(f"Failed to create core collaborators. {a_result_core.info()}")
                return Result(code=a_result_core.code(), message=a_result_core.message())
            artists = [
                ArtistRow(id=core.id, youtube_id=identities[name], name=name, image_id=image_id)
                for name, core in zip(missing, a_result_core.result(), strict=True)
            ]
            session.add_all(artists)
            await session.flush()
            existing.update({artist.youtube_id: artist for artist in artists})
        return Result(
            code=ResultCode.OK,
            message="OK",
            result={name: existing[identity] for name, identity in identities.items()},
        )

    @staticmethod
    @safe_async
    async def add_track_artist_links_async(
        session: AsyncSession, track_id: int, names: list[str], artist_map: dict[str, ArtistRow]
    ) -> Result[bool]:
        """Add every supplied credit in one idempotent statement; retain existing credits."""
        artist_ids = {artist.id for artist in artist_map.values() if artist.name in names}
        if artist_ids:
            await session.execute(
                insert(track_artists)
                .values(
                    [{"track_id": track_id, "artist_id": artist_id} for artist_id in artist_ids]
                )
                .on_conflict_do_nothing()
            )
        return Result(code=ResultCode.OK, message="OK", result=True)

    @staticmethod
    @safe_async
    async def get_or_create_album_with_image_id_async(
        session: AsyncSession,
        raw: "YoutubeMusicAlbum",
        artist_map: dict[str, ArtistRow],
        provider_id: int,
        image_id: int,
    ) -> Result[AlbumRow]:
        stmt = (
            select(AlbumRow)
            .where(AlbumRow.youtube_id == raw.youtube_id)
            .options(selectinload(AlbumRow.core_album))
        )
        result = await session.execute(stmt)
        existing: AlbumRow | None = result.scalar_one_or_none()
        if existing:
            return Result(code=ResultCode.OK, message="OK", result=existing)

        release_date = str(raw.release_year) if raw.release_year else ""
        a_result_core = await CoreAlbumAccess.create_album_async(
            session=session,
            provider_id=provider_id,
            provider_url=f"https://music.youtube.com/browse/{raw.youtube_id}",
            name=raw.title,
            release_date=release_date,
            image_id=image_id,
            artist_ids=YoutubeMusicAccess._artist_ids_by_name(
                names=raw.artists or [], artist_map=artist_map
            ),
        )
        if a_result_core.is_not_ok():
            logger.error(f"Failed to create the core album. {a_result_core.info()}")
            return Result(code=a_result_core.code(), message=a_result_core.message())
        core_album = await session.get(CoreMediaRow, a_result_core.result().id)

        album_row = AlbumRow(
            id=a_result_core.result().id,
            youtube_id=raw.youtube_id,
            image_id=image_id,
            title=raw.title,
            release_date=release_date,
            year=raw.release_year,
        )
        session.add(album_row)
        await session.flush()
        if core_album is not None:
            album_row.core_album = core_album

        if raw.artists:
            await session.refresh(album_row, attribute_names=["artists"])
            for artist_name in raw.artists:
                for yt_artist in artist_map.values():
                    if yt_artist.name == artist_name:
                        album_row.artists.append(yt_artist)
                        break

        await session.flush()
        # A newly flushed row does not receive the query's selectinload relationships.
        await session.refresh(album_row, attribute_names=["image"])
        return Result(code=ResultCode.OK, message="OK", result=album_row)

    @staticmethod
    @safe_async
    async def get_or_create_track_with_image_id_async(
        session: AsyncSession,
        raw: "YoutubeMusicTrack",
        artist_map: dict[str, ArtistRow],
        album_row: AlbumRow,
        provider_id: int,
        image_id: int,
    ) -> Result[TrackRow]:
        stmt = (
            select(TrackRow)
            .where(TrackRow.youtube_id == raw.youtube_id)
            .options(
                selectinload(TrackRow.album).selectinload(AlbumRow.core_album),
                selectinload(TrackRow.image),
                selectinload(TrackRow.core_song),
            )
        )
        result = await session.execute(stmt)
        existing: TrackRow | None = result.scalar_one_or_none()
        if existing:
            linked = await YoutubeMusicAccess.add_track_artist_links_async(
                session=session, track_id=existing.id, names=raw.artists, artist_map=artist_map
            )
            if linked.is_not_ok():
                logger.error(f"Could not complete track credits. {linked.info()}")
                return Result(code=linked.code(), message=linked.message())
            return Result(code=ResultCode.OK, message="OK", result=existing)

        a_result_core = await CoreSongAccess.create_song_async(
            session=session,
            provider_id=provider_id,
            provider_url=f"https://music.youtube.com/watch?v={raw.youtube_id}",
            name=raw.title,
            album_id=album_row.id,
            duration_ms=raw.duration_ms,
            disc_number=raw.disc_number,
            track_number=raw.track_number,
            image_id=image_id,
            artist_ids=YoutubeMusicAccess._artist_ids_by_name(
                names=raw.artists, artist_map=artist_map
            ),
            is_explicit=raw.explicit,
            explicit_source="youtubeMusic:catalog" if raw.explicit is not None else None,
            isrc=raw.isrc,
        )
        if a_result_core.is_not_ok():
            logger.error(f"Failed to create the core song. {a_result_core.info()}")
            return Result(code=a_result_core.code(), message=a_result_core.message())
        core_track = await session.get(CoreMediaRow, a_result_core.result().id)

        track_row = TrackRow(
            id=a_result_core.result().id,
            youtube_id=raw.youtube_id,
            title=raw.title,
            duration_ms=raw.duration_ms,
            image_id=image_id,
            album_id=album_row.id,
            track_number=raw.track_number,
            disc_number=raw.disc_number,
            isrc=raw.isrc,
        )
        session.add(track_row)
        await session.flush()
        if core_track is not None:
            track_row.core_song = core_track
        track_row.album = album_row

        linked = await YoutubeMusicAccess.add_track_artist_links_async(
            session=session, track_id=track_row.id, names=raw.artists, artist_map=artist_map
        )
        if linked.is_not_ok():
            logger.error(f"Could not save track credits. {linked.info()}")
            return Result(code=linked.code(), message=linked.message())

        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=track_row)

    @staticmethod
    @safe_async
    @time_it
    async def get_tracks_by_public_ids_async(
        session: AsyncSession,
        public_ids: list[str],
    ) -> Result[list[TrackRow]]:
        """Batch fetch tracks by public_ids in a single query."""
        stmt: Select[tuple[TrackRow]] = (
            select(TrackRow)
            .join(
                CoreMediaRow,
                and_(
                    CoreMediaRow.id == TrackRow.id,
                    CoreMediaRow.media_type_key == MediaTypeEnum.SONG.value,
                ),
            )
            .where(CoreMediaRow.public_id.in_(public_ids))
            .options(
                selectinload(TrackRow.album).selectinload(AlbumRow.core_album),
                selectinload(TrackRow.image),
                selectinload(TrackRow.core_song),
            )
        )
        result: DBResult[tuple[TrackRow]] = await session.execute(stmt)
        tracks: list[TrackRow] = cast(list[TrackRow], result.scalars().all())

        return Result(code=ResultCode.OK, message="OK", result=tracks)

    @staticmethod
    @safe_async
    @time_it
    async def get_artists_for_tracks_batch_async(
        session: AsyncSession,
        track_ids: list[int],
    ) -> Result[dict[int, list[ArtistRow]]]:
        """Batch fetch artists for multiple tracks in a single query."""
        stmt = (
            select(ArtistRow, track_artists.c.track_id)
            .join(track_artists, ArtistRow.id == track_artists.c.artist_id)
            .where(track_artists.c.track_id.in_(track_ids))
        )
        result = await session.execute(stmt)
        rows = result.all()

        track_artists_map: dict[int, list[ArtistRow]] = {tid: [] for tid in track_ids}
        for artist_row, track_id in rows:
            track_artists_map[track_id].append(artist_row)

        return Result(code=ResultCode.OK, message="OK", result=track_artists_map)

    @staticmethod
    @safe_async
    @time_it
    async def get_albums_by_public_ids_async(
        session: AsyncSession,
        public_ids: list[str],
    ) -> Result[list[AlbumRow]]:
        """Batch fetch albums by public_ids in a single query."""
        stmt: Select[tuple[AlbumRow]] = (
            select(AlbumRow)
            .join(
                CoreMediaRow,
                and_(
                    CoreMediaRow.id == AlbumRow.id,
                    CoreMediaRow.media_type_key == MediaTypeEnum.ALBUM.value,
                ),
            )
            .where(CoreMediaRow.public_id.in_(public_ids))
        )
        result: DBResult[tuple[AlbumRow]] = await session.execute(stmt)
        albums: list[AlbumRow] = cast(list[AlbumRow], result.scalars().all())

        return Result(code=ResultCode.OK, message="OK", result=albums)

    @staticmethod
    @safe_async
    @time_it
    async def get_artists_for_albums_batch_async(
        session: AsyncSession,
        album_ids: list[int],
    ) -> Result[dict[int, list[ArtistRow]]]:
        """Batch fetch artists for multiple albums in a single query."""
        stmt = (
            select(ArtistRow, album_artists.c.album_id)
            .join(album_artists, ArtistRow.id == album_artists.c.artist_id)
            .where(album_artists.c.album_id.in_(album_ids))
        )
        result = await session.execute(stmt)
        rows = result.all()

        album_artists_map: dict[int, list[ArtistRow]] = {aid: [] for aid in album_ids}
        for artist_row, album_id in rows:
            album_artists_map[album_id].append(artist_row)

        return Result(code=ResultCode.OK, message="OK", result=album_artists_map)

    @staticmethod
    @safe_async
    @time_it
    async def get_tracks_by_album_ids_async(
        session: AsyncSession,
        album_ids: list[int],
    ) -> Result[list[TrackRow]]:
        """Batch fetch tracks by album IDs in a single query."""
        stmt: Select[tuple[TrackRow]] = (
            select(TrackRow)
            .where(TrackRow.album_id.in_(album_ids))
            .options(
                selectinload(TrackRow.image),
                selectinload(TrackRow.core_song),
            )
            .order_by(TrackRow.album_id, TrackRow.disc_number, TrackRow.track_number)
        )
        result: DBResult[tuple[TrackRow]] = await session.execute(stmt)
        tracks: list[TrackRow] = cast(list[TrackRow], result.scalars().all())

        return Result(code=ResultCode.OK, message="OK", result=tracks)

    @staticmethod
    @safe_async
    async def get_artist_public_ids_by_youtube_ids_async(
        session: AsyncSession,
        youtube_ids: list[str],
    ) -> Result[dict[str, str]]:
        """Return a mapping of youtube_id → public_id for artists in the database."""

        if not youtube_ids:
            return Result(code=ResultCode.OK, message="OK", result={})

        stmt: Select[tuple[str, str]] = (
            select(ArtistRow.youtube_id, CoreMediaRow.public_id)
            .join(CoreMediaRow, ArtistRow.id == CoreMediaRow.id)
            .where(ArtistRow.youtube_id.in_(youtube_ids))
        )
        result: DBResult[tuple[str, str]] = await session.execute(stmt)
        return Result(
            code=ResultCode.OK,
            message="OK",
            result={row[0]: row[1] for row in result.all()},
        )

    @staticmethod
    @safe_async
    async def get_search_album_availability_async(
        session: AsyncSession,
        youtube_ids: list[str],
    ) -> Result[dict[str, tuple[str, bool]]]:
        """Resolve album IDs and complete downloads in one query."""

        if not youtube_ids:
            return Result(code=ResultCode.OK, message="OK", result={})

        track_count = func.count(TrackRow.id)
        downloaded_count = func.count(StorageObjectRow.id)
        rows = await session.execute(
            select(AlbumRow.youtube_id, CoreMediaRow.public_id, track_count, downloaded_count)
            .join(CoreMediaRow, AlbumRow.id == CoreMediaRow.id)
            .outerjoin(TrackRow, TrackRow.album_id == AlbumRow.id)
            .outerjoin(
                StorageObjectRow,
                and_(StorageObjectRow.id == TrackRow.storage_object_id, StorageObjectRow.key != ""),
            )
            .where(AlbumRow.youtube_id.in_(youtube_ids))
            .group_by(AlbumRow.youtube_id, CoreMediaRow.public_id)
        )
        return Result(
            code=ResultCode.OK,
            message="OK",
            result={
                key: (public_id, total > 0 and total == ready)
                for key, public_id, total, ready in rows
            },
        )

    @staticmethod
    @safe_async
    async def get_playlist_public_ids_by_youtube_ids_async(
        session: AsyncSession,
        youtube_ids: list[str],
    ) -> Result[dict[str, str]]:
        """Return a mapping of youtube_id → public_id for playlists in the database."""

        if not youtube_ids:
            return Result(code=ResultCode.OK, message="OK", result={})

        stmt: Select[tuple[str, str]] = (
            select(PlaylistRow.youtube_id, CoreMediaRow.public_id)
            .join(CoreMediaRow, PlaylistRow.id == CoreMediaRow.id)
            .where(PlaylistRow.youtube_id.in_(youtube_ids))
        )
        result: DBResult[tuple[str, str]] = await session.execute(stmt)
        return Result(
            code=ResultCode.OK,
            message="OK",
            result={row[0]: row[1] for row in result.all()},
        )

    @staticmethod
    @safe_async
    async def get_playlists_youtube_id_from_public_ids_async(
        session: AsyncSession,
        public_ids: list[str],
    ) -> Result[dict[str, str]]:
        """Bulk-resolve public_ids to youtube_ids for playlists in one query."""

        if not public_ids:
            return Result(code=ResultCode.OK, message="OK", result={})

        stmt: Select[tuple[str, str]] = (
            select(CoreMediaRow.public_id, PlaylistRow.youtube_id)
            .join(PlaylistRow, PlaylistRow.id == CoreMediaRow.id)
            .where(
                CoreMediaRow.public_id.in_(public_ids),
                CoreMediaRow.media_type_key == MediaTypeEnum.PLAYLIST.value,
            )
        )
        result: DBResult[tuple[str, str]] = await session.execute(stmt)
        return Result(
            code=ResultCode.OK,
            message="OK",
            result={row[0]: row[1] for row in result.all()},
        )

    @staticmethod
    @safe_async
    async def get_playlists_by_youtube_ids_async(
        session: AsyncSession,
        youtube_ids: list[str],
    ) -> Result[list[PlaylistRow]]:
        """Batch fetch playlists by their youtube_ids in a single query."""

        if not youtube_ids:
            return Result(code=ResultCode.OK, message="OK", result=[])

        stmt: Select[tuple[PlaylistRow]] = (
            select(PlaylistRow)
            .join(
                CoreMediaRow,
                and_(
                    CoreMediaRow.id == PlaylistRow.id,
                    CoreMediaRow.media_type_key == MediaTypeEnum.PLAYLIST.value,
                ),
            )
            .where(PlaylistRow.youtube_id.in_(youtube_ids))
        )
        result: DBResult[tuple[PlaylistRow]] = await session.execute(stmt)
        playlists: list[PlaylistRow] = list(result.scalars().all())
        return Result(code=ResultCode.OK, message="OK", result=playlists)

    @staticmethod
    @safe_async
    async def get_or_create_playlist_with_image_id_async(
        session: AsyncSession,
        raw: "YoutubeMusicPlaylist",
        track_row_map: dict[str, TrackRow],
        provider_id: int,
        image_id: int | None = None,
    ) -> Result[PlaylistRow]:
        """Create a playlist and its track links in the database if it does not exist."""

        stmt = (
            select(PlaylistRow)
            .join(
                CoreMediaRow,
                and_(
                    CoreMediaRow.id == PlaylistRow.id,
                    CoreMediaRow.media_type_key == MediaTypeEnum.PLAYLIST.value,
                ),
            )
            .where(PlaylistRow.youtube_id == raw.youtube_id)
        )
        result = await session.execute(stmt)
        existing: PlaylistRow | None = result.scalar_one_or_none()
        if existing:
            return Result(code=ResultCode.OK, message="OK", result=existing)

        a_result_core = await CorePlaylistAccess.create_playlist_async(
            session=session,
            provider_id=provider_id,
            provider_url=f"https://music.youtube.com/playlist?list={raw.youtube_id}",
            name=raw.title or "",
            description=raw.description,
            image_id=image_id,
            owner_id=None,
            owner_name="",
            is_public=True,
        )
        if a_result_core.is_not_ok():
            logger.error(f"Failed to create the core playlist. {a_result_core.info()}")
            return Result(code=a_result_core.code(), message=a_result_core.message())
        core_playlist = await session.get(CoreMediaRow, a_result_core.result().id)

        playlist_row = PlaylistRow(
            id=a_result_core.result().id,
            youtube_id=raw.youtube_id,
            name=raw.title or "",
            owner="",
            image_id=image_id,
            description=raw.description,
        )
        session.add(playlist_row)
        await session.flush()
        if core_playlist is not None:
            playlist_row.core_playlist = core_playlist

        added_at = datetime.now(UTC)
        track_ids: list[int] = []
        for raw_track in raw.tracks:
            track_row = track_row_map.get(raw_track.youtube_id)
            if not track_row:
                continue
            session.add(
                PlaylistTrackRow(
                    playlist_id=playlist_row.id,
                    song_id=track_row.id,
                    position=len(track_ids),
                    added_at=added_at,
                    disabled=False,
                )
            )
            track_ids.append(track_row.id)

        a_result_entries = await CorePlaylistAccess.append_playlist_media_async(
            session=session,
            playlist_id=playlist_row.id,
            entries=[
                NewCorePlaylistEntry(media_id=track_id, added_at=added_at) for track_id in track_ids
            ],
        )
        if a_result_entries.is_not_ok():
            logger.error(f"Failed to add the core playlist tracks. {a_result_entries.info()}")
            return Result(code=a_result_entries.code(), message=a_result_entries.message())

        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=playlist_row)

    @staticmethod
    @safe_async
    async def get_downloaded_youtube_ids_async(
        session: AsyncSession,
        youtube_ids: list[str],
    ) -> Result[set[str]]:
        """Return the subset of youtube_ids whose path is not null."""

        if not youtube_ids:
            return Result(code=ResultCode.OK, message="OK", result=set())

        stmt: Select[tuple[str]] = select(TrackRow.youtube_id).where(
            TrackRow.youtube_id.in_(youtube_ids),
            TrackRow.storage_object_id.isnot(None),
        )
        result: DBResult[tuple[str]] = await session.execute(stmt)
        return Result(code=ResultCode.OK, message="OK", result={row[0] for row in result.all()})

    @staticmethod
    @safe_async
    async def get_downloaded_youtube_public_ids_async(
        session: AsyncSession,
        youtube_ids: list[str],
    ) -> Result[dict[str, str]]:
        """Return a mapping of youtube_id → public_id for downloaded tracks."""

        if not youtube_ids:
            return Result(code=ResultCode.OK, message="OK", result={})

        stmt: Select[tuple[str, str]] = (
            select(TrackRow.youtube_id, CoreMediaRow.public_id)
            .join(CoreMediaRow, TrackRow.id == CoreMediaRow.id)
            .where(
                TrackRow.youtube_id.in_(youtube_ids),
                TrackRow.storage_object_id.isnot(None),
            )
        )
        result: DBResult[tuple[str, str]] = await session.execute(stmt)
        return Result(
            code=ResultCode.OK,
            message="OK",
            result={row[0]: row[1] for row in result.all()},
        )

    @staticmethod
    @safe_async
    async def clear_files_async(session: AsyncSession, track_ids: list[int]) -> Result[bool]:
        """Forget the provider's own file reference after core cleared the files."""
        await session.execute(
            update(TrackRow).where(TrackRow.id.in_(track_ids)).values(storage_object_id=None)
        )
        return Result(code=ResultCode.OK, message="OK", result=True)
