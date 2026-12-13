"""Basic records passed from provider framework code to core persistence."""

from dataclasses import dataclass, field
from datetime import datetime


@dataclass
class MediaSummaryData:
    id: int
    name: str
    provider_url: str
    image_id: int | None = None


@dataclass
class AlbumData:
    id: int
    release_date: str | None = None


@dataclass
class SongData:
    id: int
    duration_ms: int
    disc_number: int
    track_number: int
    album_id: int | None = None
    real_duration_ms: int | None = None
    storage_object_id: int | None = None


@dataclass
class VideoData:
    id: int
    duration_ms: int | None = None
    real_duration_ms: int | None = None
    storage_object_id: int | None = None


@dataclass
class PlaylistData:
    id: int
    is_public: bool
    description: str | None = None
    owner_id: int | None = None
    owner_name: str | None = None


@dataclass
class ArtistData:
    source_key: str
    name: str
    provider_url: str
    media_id: int | None = None
    image_id: int | None = None


@dataclass
class MediaArtistData:
    media_id: int
    artist_key: str


@dataclass
class GenreData:
    source_key: str
    name: str


@dataclass
class ArtistGenreData:
    artist_key: str
    genre_key: str


@dataclass
class CollectionItemData:
    source_key: str
    parent_id: int
    media_id: int
    position: int
    added_at: datetime
    disabled: bool


@dataclass
class PlaylistContributorData:
    playlist_id: int
    user_id: int
    role_key: int


@dataclass
class CollectionItemDisabledData:
    source_key: str
    user_id: int


@dataclass
class CollectionItemExpandedData:
    source_key: str
    user_id: int
    is_expanded: bool


@dataclass
class StationData:
    id: int
    stream_url: str
    image_url: str | None = None
    homepage: str | None = None
    bitrate: int | None = None
    geo_lat: float | None = None
    geo_long: float | None = None
    country_key: str | None = None
    codec_key: str | None = None


@dataclass
class StationCountryData:
    source_key: str
    name: str | None = None
    country_code: str | None = None


@dataclass
class StationCodecData:
    source_key: str
    name: str | None = None


@dataclass
class StationTagData:
    source_key: str
    name: str


@dataclass
class StationTagLinkData:
    station_id: int
    tag_key: str


@dataclass
class MediaWriteData:
    media_ids: list[int] = field(default_factory=lambda: [])
    playlist_ids: list[int] = field(default_factory=lambda: [])
    album_item_keys: list[str] = field(default_factory=lambda: [])
    genre_artist_keys: list[str] = field(default_factory=lambda: [])
    removed_ids: list[int] = field(default_factory=lambda: [])
    summaries: list[MediaSummaryData] = field(default_factory=lambda: [])
    albums: list[AlbumData] = field(default_factory=lambda: [])
    songs: list[SongData] = field(default_factory=lambda: [])
    videos: list[VideoData] = field(default_factory=lambda: [])
    playlists: list[PlaylistData] = field(default_factory=lambda: [])
    artists: list[ArtistData] = field(default_factory=lambda: [])
    credits: list[MediaArtistData] = field(default_factory=lambda: [])
    genres: list[GenreData] = field(default_factory=lambda: [])
    artist_genres: list[ArtistGenreData] = field(default_factory=lambda: [])
    items: list[CollectionItemData] = field(default_factory=lambda: [])
    contributors: list[PlaylistContributorData] = field(default_factory=lambda: [])
    disabled_items: list[CollectionItemDisabledData] = field(default_factory=lambda: [])
    expanded_items: list[CollectionItemExpandedData] = field(default_factory=lambda: [])
    stations: list[StationData] = field(default_factory=lambda: [])
    countries: list[StationCountryData] = field(default_factory=lambda: [])
    codecs: list[StationCodecData] = field(default_factory=lambda: [])
    tags: list[StationTagData] = field(default_factory=lambda: [])
    station_tags: list[StationTagLinkData] = field(default_factory=lambda: [])


@dataclass
class CollectionItemsWriteData:
    """Individual collection entries; requested keys without an item are removed."""

    parent_ids: list[int] = field(default_factory=lambda: [])
    item_keys: list[str] = field(default_factory=lambda: [])
    items: list[CollectionItemData] = field(default_factory=lambda: [])
    disabled_items: list[CollectionItemDisabledData] = field(default_factory=lambda: [])
    expanded_items: list[CollectionItemExpandedData] = field(default_factory=lambda: [])
