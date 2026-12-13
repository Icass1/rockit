"""Basic catalog projection for locally imported YouTube media."""

from core.access.catalogProjection import (
    register,
    register_artist,
    register_media,
)

register_media(
    "youtube.video",
    "video",
    dict(
        duration_ms="s.duration_ms",
        real_duration_ms="s.real_duration_ms",
        storage_object_id="s.storage_object_id",
    ),
    url="s.youtube_url",
)
register_media(
    "youtube.playlist",
    "playlist",
    dict(description="s.description", owner_name="s.owner", is_public="TRUE"),
    url="'https://www.youtube.com/playlist?list=' || s.youtube_id",
)
register_artist("youtube.channel", url="'https://www.youtube.com/channel/' || s.youtube_id")
register(
    "youtube.video",
    "media_artist",
    dict(media_id="s.id", artist_key="'youtube.channel:' || s.channel_id::text"),
    keys=("media_id", "artist_key"),
)
register(
    "youtube.playlist_video",
    "collection_item",
    dict(
        source_key="'youtube.playlist_video:' || s.playlist_id::text || ':' || s.video_id::text",
        parent_id="s.playlist_id",
        media_id="s.video_id",
        position="s.video_id",
        added_at="s.added_at",
        disabled="s.disabled",
    ),
    keys=("source_key",),
)
