"""Transactional basic-media projection owned by the Spotify adapter."""

from core.access.catalogProjection import (
    register,
    register_album_items,
    register_artist,
    register_credits,
    register_media,
    source_key,
)

SCHEMA = "spotify_scrapper"
register_media(
    f"{SCHEMA}.album",
    "album",
    dict(release_date="s.release_date"),
    url="'https://open.spotify.com/album/' || s.spotify_id",
)
register_media(
    f"{SCHEMA}.track",
    "song",
    dict(
        album_id="s.album_id",
        duration_ms="s.duration_ms",
        real_duration_ms="s.real_duration_ms",
        disc_number="s.disc_number",
        track_number="s.track_number",
        storage_object_id="s.storage_object_id",
    ),
    image="NULL",
    url="'https://open.spotify.com/track/' || s.spotify_id",
)
register_media(
    f"{SCHEMA}.playlist",
    "playlist",
    dict(description="s.description", owner_name="s.owner", is_public="TRUE"),
    url="'https://open.spotify.com/playlist/' || s.spotify_id",
)
register_artist(f"{SCHEMA}.artist", url="'https://open.spotify.com/artist/' || s.spotify_id")
register_credits(f"{SCHEMA}.track_artist", "track_id", "artist_id", f"{SCHEMA}.artist")
register_credits(f"{SCHEMA}.album_artist", "album_id", "artist_id", f"{SCHEMA}.artist")
register_album_items(f"{SCHEMA}.track")
register(
    f"{SCHEMA}.playlist_track",
    "collection_item",
    dict(
        source_key=(
            "'spotify_scrapper.playlist_track:' || s.playlist_id::text || ':' || s.song_id::text"
        ),
        parent_id="s.playlist_id",
        media_id="s.song_id",
        position="s.song_id",
        added_at="s.added_at",
        disabled="s.disabled",
    ),
    keys=("source_key",),
)
register(
    f"{SCHEMA}.genre",
    "genre",
    dict(source_key=source_key(f"{SCHEMA}.genre"), name="s.name"),
    keys=("source_key",),
)
register(
    f"{SCHEMA}.artist_genre",
    "artist_genre",
    dict(
        artist_key=source_key(f"{SCHEMA}.artist", "artist_id"),
        genre_key=source_key(f"{SCHEMA}.genre", "genre_id"),
    ),
    keys=("artist_key", "genre_key"),
)
