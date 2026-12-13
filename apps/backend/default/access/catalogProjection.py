"""Core projection of playlist metadata, permissions, membership and user state."""

from core.access.catalogProjection import register, register_media, source_key

register_media(
    "default_schema.playlist",
    "playlist",
    dict(description="s.description", owner_id="s.owner_id", is_public="s.is_public"),
)
register(
    "default_schema.playlist_media",
    "collection_item",
    dict(
        source_key=source_key("default_schema.playlist_media"),
        parent_id="s.playlist_id",
        media_id="s.media_id",
        position="s.position",
        added_at="s.date_added",
        disabled="FALSE",
    ),
    keys=("source_key",),
)
register(
    "default_schema.playlist_contributor",
    "playlist_contributor",
    dict(playlist_id="s.playlist_id", user_id="s.user_id", role_key="s.role_key"),
    keys=("playlist_id", "user_id"),
)
register(
    "default_schema.user_disabled_playlist_media",
    "collection_item_disabled",
    dict(
        source_key=source_key("default_schema.playlist_media", "playlist_media_id"),
        user_id="s.user_id",
    ),
    keys=("source_key", "user_id"),
)
register(
    "default_schema.user_playlist_media_expanded",
    "collection_item_expanded",
    dict(
        source_key=source_key("default_schema.playlist_media", "playlist_media_id"),
        user_id="s.user_id",
        is_expanded="s.is_expanded",
    ),
    keys=("source_key", "user_id"),
)
