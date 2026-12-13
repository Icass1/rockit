"""One-time backfill of this provider's basic core media records."""

from core.models.databaseMigration import Migration

MIGRATIONS = (
    Migration(
        version=15,
        name="backfill_spotify_scrapper_core_media",
        statements=(
            """
            LOCK TABLE spotify_scrapper.album, spotify_scrapper.album_artist,
                spotify_scrapper.artist,
                       spotify_scrapper.artist_genre, spotify_scrapper.genre,
                spotify_scrapper.playlist,
                       spotify_scrapper.playlist_track, spotify_scrapper.track,
                spotify_scrapper.track_artist IN SHARE ROW EXCLUSIVE MODE
            """,
            """
            INSERT INTO core.artist (source_key,
                                  media_id, name, image_id, provider_url)
            SELECT 'spotify_scrapper.artist:' || s.id::text, s.id, s.name, s.image_id,
                   'https://open.spotify.com/artist/' || s.spotify_id
            FROM spotify_scrapper.artist s
            WHERE TRUE ON CONFLICT (source_key) DO
                UPDATE
                SET media_id=EXCLUDED.media_id, name=EXCLUDED.name,
                image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.genre (source_key, name)
            SELECT 'spotify_scrapper.genre:' || s.id::text, s.name
            FROM spotify_scrapper.genre s
            WHERE TRUE ON CONFLICT (source_key) DO
                UPDATE
                SET name=EXCLUDED.name
            """,
            """
            INSERT INTO core.media_summary (id,
                                  name, image_id, provider_url)
            SELECT s.id, s.name, s.image_id,
                   'https://open.spotify.com/album/' || s.spotify_id
            FROM spotify_scrapper.album s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.media_summary (id,
                                  name, image_id, provider_url)
            SELECT s.id, s.name, NULL,
                   'https://open.spotify.com/track/' || s.spotify_id
            FROM spotify_scrapper.track s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.media_summary (id,
                                  name, image_id, provider_url)
            SELECT s.id, s.name, s.image_id,
                   'https://open.spotify.com/playlist/' || s.spotify_id
            FROM spotify_scrapper.playlist s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.media_summary (id,
                                  name, image_id, provider_url)
            SELECT s.id, s.name, s.image_id,
                   'https://open.spotify.com/artist/' || s.spotify_id
            FROM spotify_scrapper.artist s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.collection_item (source_key,
                                  parent_id, media_id, POSITION, added_at, disabled)
            SELECT 'spotify_scrapper.track:' || s.id::text, s.album_id, s.id,
                   s.disc_number::bigint * 1000000 + s.track_number, s.date_added, FALSE
            FROM spotify_scrapper.track s
            WHERE s.album_id IS NOT NULL ON CONFLICT (source_key) DO
                UPDATE
                SET parent_id=EXCLUDED.parent_id, media_id=EXCLUDED.media_id,
                POSITION=EXCLUDED.position,
            added_at=EXCLUDED.added_at,
            disabled=EXCLUDED.disabled
            """,
            """
            INSERT INTO core.collection_item (source_key,
                                  parent_id, media_id, POSITION, added_at, disabled)
            SELECT 'spotify_scrapper.playlist_track:' || s.playlist_id::text || ':' ||
                s.song_id::text, s.playlist_id, s.song_id, s.song_id, s.added_at, s.disabled
            FROM spotify_scrapper.playlist_track s
            WHERE TRUE ON CONFLICT (source_key) DO
                UPDATE
                SET parent_id=EXCLUDED.parent_id, media_id=EXCLUDED.media_id,
                POSITION=EXCLUDED.position,
            added_at=EXCLUDED.added_at,
            disabled=EXCLUDED.disabled
            """,
            """
            INSERT INTO core.album (id, release_date)
            SELECT s.id, s.release_date
            FROM spotify_scrapper.album s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET release_date=EXCLUDED.release_date
            """,
            """
            INSERT INTO core.song (id,
                                  album_id, duration_ms, real_duration_ms,
                                  disc_number, track_number, storage_object_id)
            SELECT s.id, s.album_id, s.duration_ms, s.real_duration_ms, s.disc_number,
                   s.track_number, s.storage_object_id
            FROM spotify_scrapper.track s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET album_id=EXCLUDED.album_id, duration_ms=EXCLUDED.duration_ms,
                    real_duration_ms=EXCLUDED.real_duration_ms,
                disc_number=EXCLUDED.disc_number,
                    track_number=EXCLUDED.track_number,
                storage_object_id=EXCLUDED.storage_object_id
            """,
            """
            INSERT INTO core.playlist (id,
                                  description, owner_name, is_public)
            SELECT s.id, s.description, s.owner, TRUE
            FROM spotify_scrapper.playlist s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET description=EXCLUDED.description, owner_name=EXCLUDED.owner_name,
                is_public=EXCLUDED.is_public
            """,
            """
            INSERT INTO core.media_artist (media_id,
                                  artist_key)
            SELECT s.track_id, 'spotify_scrapper.artist:' || s.artist_id::text
            FROM spotify_scrapper.track_artist s
            WHERE TRUE ON CONFLICT (media_id, artist_key) DO NOTHING
            """,
            """
            INSERT INTO core.media_artist (media_id,
                                  artist_key)
            SELECT s.album_id, 'spotify_scrapper.artist:' || s.artist_id::text
            FROM spotify_scrapper.album_artist s
            WHERE TRUE ON CONFLICT (media_id, artist_key) DO NOTHING
            """,
            """
            INSERT INTO core.artist_genre (artist_key,
                                  genre_key)
            SELECT 'spotify_scrapper.artist:' || s.artist_id::text, 'spotify_scrapper.genre:'
                || s.genre_id::text
            FROM spotify_scrapper.artist_genre s
            WHERE TRUE ON CONFLICT (artist_key, genre_key) DO NOTHING
            """,
        ),
    ),
)
