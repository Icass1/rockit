"""Basic catalog projection for locally imported YouTube Music media."""

from core.access.catalogProjection import (
    register,
    register_album_items,
    register_artist,
    register_credits,
    register_media,
)

register_media(
    "youtube_music.album",
    "album",
    dict(release_date="s.release_date"),
    name="title",
    url="'https://music.youtube.com/browse/' || s.youtube_id",
)
register_media(
    "youtube_music.track",
    "song",
    dict(
        album_id="s.album_id",
        duration_ms="s.duration_ms",
        disc_number="s.disc_number",
        track_number="s.track_number",
        storage_object_id="s.storage_object_id",
    ),
    name="title",
    url="'https://music.youtube.com/watch?v=' || s.youtube_id",
)
register_media(
    "youtube_music.playlist",
    "playlist",
    dict(description="s.description", owner_name="s.owner", is_public="TRUE"),
    url="'https://music.youtube.com/playlist?list=' || s.youtube_id",
)
register_artist("youtube_music.artist", url="'https://music.youtube.com/channel/' || s.youtube_id")
register_credits("youtube_music.track_artists", "track_id", "artist_id", "youtube_music.artist")
register_credits("youtube_music.album_artists", "album_id", "artist_id", "youtube_music.artist")
register_album_items("youtube_music.track")
register(
    "youtube_music.playlist_track",
    "collection_item",
    dict(
        source_key=(
            "'youtube_music.playlist_track:' || s.playlist_id::text || ':' || s.position::text"
        ),
        parent_id="s.playlist_id",
        media_id="s.song_id",
        position="s.position",
        added_at="s.added_at",
        disabled="s.disabled",
    ),
    keys=("source_key",),
)
