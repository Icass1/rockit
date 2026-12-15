"""Bulk inserts of a synthetic library, for measuring the sync engine at scale.

Every statement is set-based (``generate_series``), so the query count stays the
same whatever the library size. Rows are tagged in ``core.media.provider_url``
with ``fixture:<tag>:<kind>:<n>`` so later statements can find them and a tag is
never reused.
"""

from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.enums.mediaTypeEnum import MediaTypeEnum
from core.enums.playlistContributorRoleEnum import PlaylistContributorRoleEnum
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result

logger = getLogger(__name__)


@dataclass(frozen=True)
class SyncFixtureShape:
    """How large a synthetic library is."""

    artists: int
    albums: int
    songs: int
    playlists: int
    large_playlists: int
    large_playlist_entries: int
    playlist_entries: int


@dataclass(frozen=True)
class SyncFixtureCounts:
    library: int
    collections: int
    media: int
    playlist_entries: int


_MEDIA = text(
    """
    INSERT INTO core.media (public_id, provider_id, media_type_key, provider_url)
    SELECT left(md5(:tag || ':' || :kind || ':' || n), 32), :provider_id, :type_key,
           'fixture:' || :tag || ':' || :kind || ':' || n
    FROM generate_series(1, CAST(:count AS int)) AS n
    """
)

_FIXTURE_IDS = """
    SELECT id, split_part(provider_url, ':', 4)::int AS n
    FROM core.media WHERE provider_url LIKE 'fixture:' || :tag || ':{kind}:%'
"""

_ARTISTS = text(
    f"""
    INSERT INTO core.artist (id, name)
    SELECT m.id, 'Fixture artist ' || m.n FROM ({_FIXTURE_IDS.format(kind="artist")}) AS m
    """
)

_ALBUMS = text(
    f"""
    INSERT INTO core.album (id, name, release_date)
    SELECT m.id, 'Fixture album ' || m.n, '2020-01-01'
    FROM ({_FIXTURE_IDS.format(kind="album")}) AS m
    """
)

_ALBUM_ARTISTS = text(
    f"""
    INSERT INTO core.album_artist (album_id, artist_id, position)
    SELECT al.id, ar.id, 0
    FROM ({_FIXTURE_IDS.format(kind="album")}) AS al
    JOIN ({_FIXTURE_IDS.format(kind="artist")}) AS ar
      ON ar.n = (al.n - 1) % CAST(:artists AS int) + 1
    """
)

_SONGS = text(
    f"""
    INSERT INTO core.song (id, name, album_id, duration_ms, disc_number, track_number)
    SELECT s.id, 'Fixture song ' || s.n, al.id, 180000 + (s.n % 120) * 1000, 1,
           (s.n - 1) / CAST(:albums AS int) + 1
    FROM ({_FIXTURE_IDS.format(kind="song")}) AS s
    JOIN ({_FIXTURE_IDS.format(kind="album")}) AS al ON al.n = (s.n - 1) % CAST(:albums AS int) + 1
    """
)

_SONG_ARTISTS = text(
    f"""
    INSERT INTO core.song_artist (song_id, artist_id, position)
    SELECT s.id, ar.id, 0
    FROM ({_FIXTURE_IDS.format(kind="song")}) AS s
    JOIN ({_FIXTURE_IDS.format(kind="artist")}) AS ar
      ON ar.n = ((s.n - 1) % CAST(:albums AS int)) % CAST(:artists AS int) + 1
    """
)

_PLAYLISTS = text(
    f"""
    INSERT INTO core.playlist (id, name, owner_id, owner_name, is_public)
    SELECT p.id, 'Fixture playlist ' || p.n, :user_id, u.username, true
    FROM ({_FIXTURE_IDS.format(kind="playlist")}) AS p
    CROSS JOIN (SELECT username FROM core."user" WHERE id = :user_id) AS u
    """
)

_CONTRIBUTORS = text(
    f"""
    INSERT INTO core.playlist_contributor (playlist_id, user_id, role_key)
    SELECT p.id, :user_id, :owner_role
    FROM ({_FIXTURE_IDS.format(kind="playlist")}) AS p
    """
)

# The first ``large`` playlists hold ``large_entries`` songs, the rest ``entries``;
# each starts at a different song, so playlists overlap but differ.
_PLAYLIST_MEDIA = text(
    f"""
    INSERT INTO core.playlist_media (playlist_id, media_id, position, added_at, disabled)
    SELECT p.id, s.id, e.position, now() - make_interval(secs => e.position), false
    FROM ({_FIXTURE_IDS.format(kind="playlist")}) AS p
    CROSS JOIN LATERAL generate_series(
        0,
        CASE WHEN p.n <= CAST(:large AS int) THEN CAST(:large_entries AS int)
             ELSE CAST(:entries AS int) END - 1
    ) AS e(position)
    JOIN ({_FIXTURE_IDS.format(kind="song")}) AS s
      ON s.n = (p.n * 7919 + e.position) % CAST(:songs AS int) + 1
    """
)

_LIBRARY = text(
    """
    INSERT INTO core.user_library_media (user_id, media_id, date_added)
    SELECT :user_id, m.id,
           now() - make_interval(secs => row_number() OVER (ORDER BY m.id)::int)
    FROM core.media m
    WHERE m.provider_url LIKE 'fixture:' || :tag || ':%'
      AND split_part(m.provider_url, ':', 3) IN ('album', 'playlist', 'song')
    """
)


class SyncFixtureAccess:
    @staticmethod
    @safe_async
    async def seed_async(
        session: AsyncSession, user_id: int, tag: str, provider_id: int, shape: SyncFixtureShape
    ) -> Result[SyncFixtureCounts]:
        """Insert a synthetic library for one user; the caller commits."""
        kinds: list[tuple[str, MediaTypeEnum, int]] = [
            ("artist", MediaTypeEnum.ARTIST, shape.artists),
            ("album", MediaTypeEnum.ALBUM, shape.albums),
            ("song", MediaTypeEnum.SONG, shape.songs),
            ("playlist", MediaTypeEnum.PLAYLIST, shape.playlists),
        ]
        for kind, media_type, count in kinds:
            await session.execute(
                _MEDIA,
                {
                    "tag": tag,
                    "kind": kind,
                    "provider_id": provider_id,
                    "type_key": media_type.value,
                    "count": count,
                },
            )
        await session.execute(_ARTISTS, {"tag": tag})
        await session.execute(_ALBUMS, {"tag": tag})
        await session.execute(_ALBUM_ARTISTS, {"tag": tag, "artists": shape.artists})
        await session.execute(_SONGS, {"tag": tag, "albums": shape.albums})
        await session.execute(
            _SONG_ARTISTS, {"tag": tag, "albums": shape.albums, "artists": shape.artists}
        )
        await session.execute(_PLAYLISTS, {"tag": tag, "user_id": user_id})
        await session.execute(
            _CONTRIBUTORS,
            {
                "tag": tag,
                "user_id": user_id,
                "owner_role": PlaylistContributorRoleEnum.OWNER.value,
            },
        )
        entries = await session.execute(
            _PLAYLIST_MEDIA,
            {
                "tag": tag,
                "large": shape.large_playlists,
                "large_entries": shape.large_playlist_entries,
                "entries": shape.playlist_entries,
                "songs": shape.songs,
            },
        )
        library = await session.execute(_LIBRARY, {"tag": tag, "user_id": user_id})
        return Result[SyncFixtureCounts].ok(
            SyncFixtureCounts(
                library=int(getattr(library, "rowcount", 0) or 0),
                collections=shape.albums + shape.playlists,
                media=shape.songs,
                playlist_entries=int(getattr(entries, "rowcount", 0) or 0),
            )
        )
