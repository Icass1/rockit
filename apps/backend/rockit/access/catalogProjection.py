"""Basic catalog projection for uploaded media and local artist credits."""

from core.access.catalogProjection import (
    register_album_items,
    register_artist,
    register_credits,
    register_media,
)

register_media("rockit.album", "album", dict(release_date="s.release_date"))
register_media(
    "rockit.song",
    "song",
    dict(
        album_id="s.album_id",
        duration_ms="s.duration_ms",
        disc_number="s.disc_number",
        track_number="s.track_number",
        storage_object_id="s.storage_object_id",
    ),
)
register_media(
    "rockit.video",
    "video",
    dict(duration_ms="s.duration_ms", storage_object_id="s.storage_object_id"),
)
register_artist("rockit.artist", has_media=False)
for kind in ("song", "album", "video"):
    register_credits(f"rockit.{kind}_artists", f"{kind}_id", "artist_id", "rockit.artist")
register_album_items("rockit.song")
