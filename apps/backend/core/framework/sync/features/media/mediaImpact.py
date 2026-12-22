"""Turn change-log rows into what they change for one user."""

from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.syncAccess import SyncAccess, SyncChangeRecord
from logger import getLogger
from result import Result

logger = getLogger(__name__)


@dataclass
class SyncImpact:
    """Media ids a batch of changes touches, before checking what the user holds."""

    # Rebuild these rows if the user holds them.
    entities: set[int] = field(default_factory=lambda: set[int]())
    # Newly linked into a collection or the library: send everything they contain.
    linked: set[int] = field(default_factory=lambda: set[int]())
    # The user's library entry of these media was added or removed.
    library: set[int] = field(default_factory=lambda: set[int]())
    # The user liked these media: they join the synced graph.
    liked: set[int] = field(default_factory=lambda: set[int]())
    # Albums and playlists deleted from core; their media row may remain.
    deleted: set[int] = field(default_factory=lambda: set[int]())
    # Media rows deleted from core: public id to media type key.
    deleted_media: dict[str, int] = field(default_factory=lambda: dict[str, int]())
    # Albums whose catalog row may have changed (ids that are no album are harmless).
    # Songs point at that row, so whoever holds one of their songs gets it again.
    albums: set[int] = field(default_factory=lambda: set[int]())

    def is_empty(self) -> bool:
        return not (
            self.entities
            or self.linked
            or self.library
            or self.liked
            or self.deleted
            or self.deleted_media
        )


def _int(data: dict[str, Any] | None, key: str) -> int | None:
    value = None if data is None else data.get(key)
    return value if isinstance(value, int) else None


class SyncImpactResolver:
    @staticmethod
    async def resolve_async(
        session: AsyncSession, user_id: int, changes: Sequence[SyncChangeRecord]
    ) -> Result[SyncImpact]:
        """Map each changed core row to the media ids whose synced rows it alters."""
        impact = SyncImpact()
        artist_ids: set[int] = set()
        albums = impact.albums
        disabled_entries: set[int] = set()
        for change in changes:
            new, old = change.row_data, change.old_data
            rows = [row for row in (new, old) if row is not None]
            match change.table_name:
                case "user_library_media":
                    if _int(new, "user_id") == user_id:
                        media_id = _int(new, "media_id")
                        if media_id is not None:
                            impact.library.add(media_id)
                            if change.op != "D":
                                impact.linked.add(media_id)
                case "user_liked_media":
                    # An unlike leaves the media row on the client, as a library
                    # removal does; the likes source deletes the like itself.
                    if change.op != "D" and _int(new, "user_id") == user_id:
                        media_id = _int(new, "media_id")
                        if media_id is not None:
                            impact.liked.add(media_id)
                            impact.linked.add(media_id)
                case "playlist_media":
                    for row in rows:
                        impact.entities.update(
                            i for i in (_int(row, "playlist_id"),) if i is not None
                        )
                    if change.op != "D":
                        impact.linked.update(i for i in (_int(new, "media_id"),) if i is not None)
                case "playlist_media_disabled":
                    if _int(new, "user_id") == user_id:
                        disabled_entries.update(
                            i for i in (_int(new, "playlist_media_id"),) if i is not None
                        )
                case "playlist_contributor":
                    impact.entities.update(
                        i for row in rows for i in (_int(row, "playlist_id"),) if i is not None
                    )
                case "album_artist":
                    album_ids = [
                        i for row in rows for i in (_int(row, "album_id"),) if i is not None
                    ]
                    impact.entities.update(album_ids)
                    albums.update(album_ids)
                case "song_artist":
                    impact.entities.update(
                        i for row in rows for i in (_int(row, "song_id"),) if i is not None
                    )
                case "video_artist":
                    impact.entities.update(
                        i for row in rows for i in (_int(row, "video_id"),) if i is not None
                    )
                case "video":
                    impact.entities.update(
                        i for row in rows for i in (_int(row, "id"),) if i is not None
                    )
                case "song":
                    # A song is also an entry of its album, before and after the change.
                    impact.entities.update(
                        i
                        for row in rows
                        for i in (_int(row, "id"), _int(row, "album_id"))
                        if i is not None
                    )
                case "artist":
                    artist_ids.update(
                        i for row in rows for i in (_int(row, "id"),) if i is not None
                    )
                case "playlist" | "album" | "media":
                    ids = [i for row in rows for i in (_int(row, "id"),) if i is not None]
                    impact.entities.update(ids)
                    if change.table_name != "playlist":
                        # Only the ids that are albums have songs.
                        albums.update(ids)
                    if change.op == "D" and change.table_name != "media":
                        impact.deleted.update(i for i in (_int(new, "id"),) if i is not None)
                    if change.op == "D" and change.table_name == "media":
                        public_id = new.get("public_id")
                        type_key = _int(new, "media_type_key")
                        if isinstance(public_id, str) and type_key is not None:
                            impact.deleted_media[public_id] = type_key
                case _:
                    logger.warning(f"Unhandled synced table {change.table_name}")
        if artist_ids:
            credited = await SyncAccess.credited_media_async(
                session=session, artist_ids=list(artist_ids)
            )
            if credited.is_not_ok():
                logger.error(f"Could not resolve artist credits. {credited.info()}")
                return Result[SyncImpact].from_result(credited)
            impact.entities.update(credited.result())
            # A song without credits of its own shows its album's artists.
            albums.update(credited.result())
        if disabled_entries:
            playlists = await SyncAccess.playlists_of_entries_async(
                session=session, entry_ids=list(disabled_entries)
            )
            if playlists.is_not_ok():
                logger.error(f"Could not resolve disabled entries. {playlists.info()}")
                return Result[SyncImpact].from_result(playlists)
            impact.entities.update(playlists.result())
        return Result[SyncImpact].ok(impact)
