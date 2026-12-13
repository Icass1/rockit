"""Names, membership, summaries and credits of core media, for collection browsing.

Every query reads core tables only. Album membership is the song's album; playlist
membership is core.playlist_media, minus entries the user disabled for themselves.
"""

from sqlalchemy import Integer, String, exists, func, literal, select, union_all
from sqlalchemy.sql.selectable import Subquery

from core.access.db.shared_metadata import shared_metadata


class CollectionCatalog:
    @staticmethod
    def metadata() -> Subquery:
        """id, name, image_id of every media item that has a name."""
        song = shared_metadata.tables["core.song"]
        album = shared_metadata.tables["core.album"]
        artist = shared_metadata.tables["core.artist"]
        video = shared_metadata.tables["core.video"]
        playlist = shared_metadata.tables["core.playlist"]
        station = shared_metadata.tables["core.station"]
        return union_all(
            select(
                song.c.id,
                song.c.name,
                func.coalesce(song.c.image_id, album.c.image_id).label("image_id"),
            ).outerjoin(album, album.c.id == song.c.album_id),
            select(album.c.id, album.c.name, album.c.image_id),
            select(artist.c.id, artist.c.name, artist.c.image_id),
            select(video.c.id, video.c.name, video.c.image_id),
            select(playlist.c.id, playlist.c.name, playlist.c.image_id),
            select(station.c.id, station.c.name, literal(None, Integer).label("image_id")),
        ).subquery("collection_metadata")

    @staticmethod
    def edges(user_id: int) -> Subquery:
        """parent_id, media_id, position, added_at of album songs and playlist entries."""
        media = shared_metadata.tables["core.media"]
        song = shared_metadata.tables["core.song"]
        members = shared_metadata.tables["core.playlist_media"]
        disabled = shared_metadata.tables["core.playlist_media_disabled"]
        album_songs = (
            select(
                song.c.album_id.label("parent_id"),
                song.c.id.label("media_id"),
                (
                    func.coalesce(song.c.disc_number, 0) * 1000000
                    + func.coalesce(song.c.track_number, 0)
                ).label("position"),
                media.c.date_added.label("added_at"),
            )
            .join(media, media.c.id == song.c.id)
            .where(song.c.album_id.is_not(None))
        )
        playlist_entries = select(
            members.c.playlist_id.label("parent_id"),
            members.c.media_id.label("media_id"),
            members.c.position.label("position"),
            members.c.added_at.label("added_at"),
        ).where(
            members.c.disabled.is_(False),
            ~exists(
                select(disabled.c.playlist_media_id).where(
                    disabled.c.user_id == user_id,
                    disabled.c.playlist_media_id == members.c.id,
                )
            ),
        )
        return union_all(album_songs, playlist_entries).subquery("collection_edges")

    @staticmethod
    def details() -> Subquery:
        """Album and playlist summary fields, without their contents."""
        album = shared_metadata.tables["core.album"]
        playlist = shared_metadata.tables["core.playlist"]
        return union_all(
            select(
                album.c.id.label("id"),
                album.c.image_id.label("image_id"),
                album.c.release_date.label("release_date"),
                literal(None, String).label("description"),
                literal(None, Integer).label("owner_id"),
                literal(None, String).label("owner"),
            ),
            select(
                playlist.c.id.label("id"),
                playlist.c.image_id.label("image_id"),
                literal(None, String).label("release_date"),
                playlist.c.description.label("description"),
                playlist.c.owner_id.label("owner_id"),
                playlist.c.owner_name.label("owner"),
            ),
        ).subquery("collection_details")

    @staticmethod
    def artists() -> Subquery:
        """Album credits in order, with each artist's provider name."""
        links = shared_metadata.tables["core.album_artist"]
        artist = shared_metadata.tables["core.artist"]
        media = shared_metadata.tables["core.media"]
        provider = shared_metadata.tables["core.provider"]
        return (
            select(
                links.c.album_id.label("parent_id"),
                artist.c.id.label("artist_id"),
                links.c.position.label("position"),
                artist.c.name.label("name"),
                artist.c.image_id.label("image_id"),
                provider.c.name.label("provider"),
            )
            .join(artist, artist.c.id == links.c.artist_id)
            .join(media, media.c.id == artist.c.id)
            .join(provider, provider.c.id == media.c.provider_id)
            .subquery("collection_artists")
        )


collection_catalog = CollectionCatalog()
