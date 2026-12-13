from typing import cast

from sqlalchemy import Table

from core.enums.mediaTypeEnum import MediaTypeEnum
from core.models.metadataReviewTables import MetadataReviewTables
from spotify.access.db.associationTables.album_artists import album_artists
from spotify.access.db.associationTables.song_artists import song_artists
from spotify.access.db.ormModels.album import AlbumRow
from spotify.access.db.ormModels.artist import ArtistRow
from spotify.access.db.ormModels.track import TrackRow


class MetadataReviewAccess:
    @staticmethod
    def tables() -> MetadataReviewTables:
        return MetadataReviewTables(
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
        )
