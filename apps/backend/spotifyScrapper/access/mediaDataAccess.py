"""Read this provider's basic records for explicit core updates."""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.models.mediaWriteData import (
    AlbumData,
    ArtistData,
    ArtistGenreData,
    CollectionItemData,
    GenreData,
    MediaArtistData,
    MediaSummaryData,
    MediaWriteData,
    PlaylistData,
    SongData,
)
from core.utils.safeAsyncCall import safe_async
from result import Result


class MediaDataAccess:
    @staticmethod
    @safe_async
    async def get_async(
        session: AsyncSession,
        media_ids: list[int] | None = None,
        public_ids: list[str] | None = None,
    ) -> Result[MediaWriteData]:
        await session.flush()
        identities = await session.execute(
            text("""
                SELECT media.id FROM core.media media
                JOIN core.provider provider ON provider.id=media.provider_id
                WHERE provider.module=:module
                    AND (media.id = ANY(CAST(:ids AS integer[]))
                         OR media.public_id = ANY(CAST(:public_ids AS text[])))
            """),
            {"module": "spotifyScrapper", "ids": media_ids or [], "public_ids": public_ids or []},
        )
        ids = list(identities.scalars())
        if ids:
            albums = await session.execute(
                text(
                    """
                SELECT DISTINCT album_id FROM spotify_scrapper.track WHERE id =
                    ANY(CAST(:media_ids AS integer[])) AND album_id IS NOT NULL
                """
                ),
                {"media_ids": ids},
            )
            ids.extend(albums.scalars())
        ids = sorted(set(ids))
        data = MediaWriteData(media_ids=ids)
        if not ids:
            return Result[MediaWriteData].ok(data)
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS id,
                    s.name AS name,
                    s.image_id AS image_id,
                    'https://open.spotify.com/album/' || s.spotify_id AS provider_url
                FROM spotify_scrapper.album s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                ORDER BY s.id FOR UPDATE OF s
                """),
            {"media_ids": ids},
        )
        data.summaries.extend(MediaSummaryData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS id,
                    s.name AS name,
                    NULL AS image_id,
                    'https://open.spotify.com/track/' || s.spotify_id AS provider_url
                FROM spotify_scrapper.track s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                ORDER BY s.id FOR UPDATE OF s
                """),
            {"media_ids": ids},
        )
        data.summaries.extend(MediaSummaryData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS id,
                    s.name AS name,
                    s.image_id AS image_id,
                    'https://open.spotify.com/playlist/' || s.spotify_id AS provider_url
                FROM spotify_scrapper.playlist s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                ORDER BY s.id FOR UPDATE OF s
                """),
            {"media_ids": ids},
        )
        data.summaries.extend(MediaSummaryData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS id,
                    s.name AS name,
                    s.image_id AS image_id,
                    'https://open.spotify.com/artist/' || s.spotify_id AS provider_url
                FROM spotify_scrapper.artist s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                ORDER BY s.id FOR UPDATE OF s
                """),
            {"media_ids": ids},
        )
        data.summaries.extend(MediaSummaryData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    'spotify_scrapper.artist:' || s.id::text AS source_key,
                    s.id AS media_id,
                    s.name AS name,
                    s.image_id AS image_id,
                    'https://open.spotify.com/artist/' || s.spotify_id AS provider_url
                FROM spotify_scrapper.artist s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))
                    OR s.id IN
                    (SELECT c.artist_id
                FROM spotify_scrapper.track_artist c
                WHERE c.track_id = ANY(CAST(:media_ids AS integer[])))
                    OR s.id IN
                    (SELECT c.artist_id
                FROM spotify_scrapper.album_artist c
                WHERE c.album_id = ANY(CAST(:media_ids AS integer[]))))
                ORDER BY s.id FOR UPDATE OF s
                """),
            {"media_ids": ids},
        )
        data.artists.extend(ArtistData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    'spotify_scrapper.genre:' || s.id::text AS source_key,
                    s.name AS name
                FROM spotify_scrapper.genre s
                WHERE (s.id IN
                    (SELECT ag.genre_id
                FROM spotify_scrapper.artist_genre ag
                WHERE ag.artist_id IN
                    (SELECT s.id
                FROM spotify_scrapper.artist s
                WHERE s.id = ANY(CAST(:media_ids AS integer[]))
                    OR s.id IN
                    (SELECT c.artist_id
                FROM spotify_scrapper.track_artist c
                WHERE c.track_id = ANY(CAST(:media_ids AS
                    integer[])))
                    OR s.id IN
                    (SELECT c.artist_id
                FROM spotify_scrapper.album_artist c
                WHERE c.album_id = ANY(CAST(:media_ids AS
                    integer[]))))))
                """),
            {"media_ids": ids},
        )
        data.genres.extend(GenreData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    'spotify_scrapper.track:' || s.id::text AS source_key,
                    s.album_id AS parent_id,
                    s.id AS media_id,
                    s.disc_number::bigint * 1000000 + s.track_number AS POSITION,
                    s.date_added AS added_at,
                    FALSE AS disabled
                FROM spotify_scrapper.track s
                WHERE (s.album_id IS NOT NULL)
                    AND (s.id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.items.extend(CollectionItemData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    'spotify_scrapper.playlist_track:' || s.playlist_id::text || ':' ||
                    s.song_id::text AS source_key,
                    s.playlist_id AS parent_id,
                    s.song_id AS media_id,
                    s.song_id AS POSITION,
                    s.added_at AS added_at,
                    s.disabled AS disabled
                FROM spotify_scrapper.playlist_track s
                WHERE (s.playlist_id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.items.extend(CollectionItemData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS id,
                    s.release_date AS release_date
                FROM spotify_scrapper.album s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.albums.extend(AlbumData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS id,
                    s.album_id AS album_id,
                    s.duration_ms AS duration_ms,
                    s.real_duration_ms AS real_duration_ms,
                    s.disc_number AS disc_number,
                    s.track_number AS track_number,
                    s.storage_object_id AS storage_object_id
                FROM spotify_scrapper.track s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.songs.extend(SongData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS id,
                    s.description AS description,
                    s.owner AS owner_name,
                    TRUE AS is_public
                FROM spotify_scrapper.playlist s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.playlists.extend(PlaylistData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.track_id AS media_id,
                    'spotify_scrapper.artist:' || s.artist_id::text AS artist_key
                FROM spotify_scrapper.track_artist s
                WHERE (s.track_id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.credits.extend(MediaArtistData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.album_id AS media_id,
                    'spotify_scrapper.artist:' || s.artist_id::text AS artist_key
                FROM spotify_scrapper.album_artist s
                WHERE (s.album_id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.credits.extend(MediaArtistData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                'spotify_scrapper.artist:' || s.artist_id::text AS artist_key,
                'spotify_scrapper.genre:'
                || s.genre_id::text AS genre_key
                FROM spotify_scrapper.artist_genre s
                WHERE (s.artist_id IN
                (SELECT s.id
                FROM spotify_scrapper.artist s
                WHERE s.id = ANY(CAST(:media_ids AS integer[]))
                OR s.id IN
                (SELECT c.artist_id
                FROM spotify_scrapper.track_artist c
                WHERE c.track_id = ANY(CAST(:media_ids AS integer[])))
                OR s.id IN
                (SELECT c.artist_id
                FROM spotify_scrapper.album_artist c
                WHERE c.album_id = ANY(CAST(:media_ids AS integer[])))))
            """),
            {"media_ids": ids},
        )
        data.artist_genres.extend(ArtistGenreData(**dict(row)) for row in rows.mappings())
        data.album_item_keys = [f"spotify_scrapper.track:{media_id}" for media_id in ids]
        data.playlist_ids = [playlist.id for playlist in data.playlists]
        data.genre_artist_keys = [artist.source_key for artist in data.artists]
        return Result[MediaWriteData].ok(data)
