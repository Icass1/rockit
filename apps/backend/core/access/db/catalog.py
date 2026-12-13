"""Persistent provider-neutral browse data; provider tables remain detail extensions."""

from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    Column,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Table,
    func,
)

from core.access.db.base import CoreBase
from core.access.db.ormModels.declarativeMixin import TZAwareTimestamp


def _media_id() -> Column[int]:
    return Column("id", Integer, ForeignKey("core.media.id", ondelete="CASCADE"), primary_key=True)


def _table(name: str, *columns: Column[Any]) -> Table:
    return Table(name, CoreBase.metadata, *columns, schema="core")


media_summary = _table(
    "media_summary",
    _media_id(),
    Column("name", String, nullable=False),
    Column("image_id", Integer, ForeignKey("core.image.id")),
    Column("provider_url", String, nullable=False, server_default=""),
)
Index(
    "ix_media_summary_name",
    media_summary.c.name,
    postgresql_using="gin",
    postgresql_ops={"name": "gin_trgm_ops"},
)
album = _table("album", _media_id(), Column("release_date", String))
song = _table(
    "song",
    _media_id(),
    Column("album_id", Integer, ForeignKey("core.media.id")),
    Column("duration_ms", Integer, nullable=False),
    Column("real_duration_ms", Integer),
    Column("disc_number", Integer, nullable=False),
    Column("track_number", Integer, nullable=False),
    Column("storage_object_id", Integer, ForeignKey("core.storage_object.id")),
)
Index(
    "ix_core_song_album_order", song.c.album_id, song.c.disc_number, song.c.track_number, song.c.id
)
video = _table(
    "video",
    _media_id(),
    Column("duration_ms", Integer),
    Column("real_duration_ms", Integer),
    Column("storage_object_id", Integer, ForeignKey("core.storage_object.id")),
)
playlist = _table(
    "playlist",
    _media_id(),
    Column("description", String),
    Column("owner_id", Integer, ForeignKey("core.user.id")),
    Column("owner_name", String),
    Column("is_public", Boolean, nullable=False, server_default="true"),
)
artist = _table(
    "artist",
    Column("source_key", String, primary_key=True),
    Column("media_id", Integer, ForeignKey("core.media.id", ondelete="CASCADE"), unique=True),
    Column("name", String, nullable=False),
    Column("image_id", Integer, ForeignKey("core.image.id")),
    Column("provider_url", String, nullable=False, server_default=""),
)
media_artist = _table(
    "media_artist",
    Column("media_id", Integer, ForeignKey("core.media.id", ondelete="CASCADE"), primary_key=True),
    Column(
        "artist_key",
        String,
        ForeignKey("core.artist.source_key", ondelete="CASCADE"),
        primary_key=True,
    ),
)
genre = _table(
    "genre", Column("source_key", String, primary_key=True), Column("name", String, nullable=False)
)
artist_genre = _table(
    "artist_genre",
    Column(
        "artist_key",
        String,
        ForeignKey("core.artist.source_key", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column(
        "genre_key",
        String,
        ForeignKey("core.genre.source_key", ondelete="CASCADE"),
        primary_key=True,
    ),
)
collection_item = _table(
    "collection_item",
    Column("source_key", String, primary_key=True),
    Column("parent_id", Integer, ForeignKey("core.media.id", ondelete="CASCADE"), nullable=False),
    Column("media_id", Integer, ForeignKey("core.media.id", ondelete="CASCADE"), nullable=False),
    Column("position", BigInteger, nullable=False),
    Column("added_at", TZAwareTimestamp, nullable=False, server_default=func.now()),
    Column("disabled", Boolean, nullable=False, server_default="false"),
)
Index(
    "ix_core_collection_parent_order",
    collection_item.c.parent_id,
    collection_item.c.position,
    collection_item.c.media_id,
)
Index("ix_core_collection_media_parent", collection_item.c.media_id, collection_item.c.parent_id)
playlist_contributor = _table(
    "playlist_contributor",
    Column(
        "playlist_id", Integer, ForeignKey("core.media.id", ondelete="CASCADE"), primary_key=True
    ),
    Column("user_id", Integer, ForeignKey("core.user.id", ondelete="CASCADE"), primary_key=True),
    Column("role_key", Integer, nullable=False),
)
collection_item_disabled = _table(
    "collection_item_disabled",
    Column(
        "source_key",
        String,
        ForeignKey("core.collection_item.source_key", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column("user_id", Integer, ForeignKey("core.user.id", ondelete="CASCADE"), primary_key=True),
)
collection_item_expanded = _table(
    "collection_item_expanded",
    Column(
        "source_key",
        String,
        ForeignKey("core.collection_item.source_key", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column("user_id", Integer, ForeignKey("core.user.id", ondelete="CASCADE"), primary_key=True),
    Column("is_expanded", Boolean, nullable=False),
)
station = _table(
    "station",
    _media_id(),
    Column("stream_url", String, nullable=False),
    Column("image_url", String),
    Column("homepage", String),
    Column("bitrate", Integer),
    Column("geo_lat", Float),
    Column("geo_long", Float),
    Column("country_key", String),
    Column("codec_key", String),
)
station_country = _table(
    "station_country",
    Column("source_key", String, primary_key=True),
    Column("name", String),
    Column("country_code", String),
)
station_codec = _table(
    "station_codec", Column("source_key", String, primary_key=True), Column("name", String)
)
station_tag = _table(
    "station_tag",
    Column("source_key", String, primary_key=True),
    Column("name", String, nullable=False),
)
station_tag_link = _table(
    "station_tag_link",
    Column(
        "station_id", Integer, ForeignKey("core.media.id", ondelete="CASCADE"), primary_key=True
    ),
    Column(
        "tag_key",
        String,
        ForeignKey("core.station_tag.source_key", ondelete="CASCADE"),
        primary_key=True,
    ),
)
