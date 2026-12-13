"""One-time backfill of this provider's basic core media records."""

from core.models.databaseMigration import Migration

MIGRATIONS = (
    Migration(
        version=16,
        name="backfill_youtube_music_core_media",
        statements=(
            """
            LOCK TABLE youtube_music.album, youtube_music.album_artists, youtube_music.artist,
                       youtube_music.playlist, youtube_music.playlist_track,
                youtube_music.track,
                       youtube_music.track_artists IN SHARE ROW EXCLUSIVE MODE
            """,
            """
            INSERT INTO core.artist (source_key,
                                  media_id, name, image_id, provider_url)
            SELECT 'youtube_music.artist:' || s.id::text, s.id, s.name, s.image_id,
                   'https://music.youtube.com/channel/' || s.youtube_id
            FROM youtube_music.artist s
            WHERE TRUE ON CONFLICT (source_key) DO
                UPDATE
                SET media_id=EXCLUDED.media_id, name=EXCLUDED.name,
                image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.media_summary (id,
                                  name, image_id, provider_url)
            SELECT s.id, s.title, s.image_id,
                   'https://music.youtube.com/browse/' || s.youtube_id
            FROM youtube_music.album s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.media_summary (id,
                                  name, image_id, provider_url)
            SELECT s.id, s.title, s.image_id,
                   'https://music.youtube.com/watch?v=' || s.youtube_id
            FROM youtube_music.track s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.media_summary (id,
                                  name, image_id, provider_url)
            SELECT s.id, s.name, s.image_id,
                   'https://music.youtube.com/playlist?list=' || s.youtube_id
            FROM youtube_music.playlist s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.media_summary (id,
                                  name, image_id, provider_url)
            SELECT s.id, s.name, s.image_id,
                   'https://music.youtube.com/channel/' || s.youtube_id
            FROM youtube_music.artist s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.collection_item (source_key,
                                  parent_id, media_id, POSITION, added_at, disabled)
            SELECT 'youtube_music.track:' || s.id::text, s.album_id, s.id,
                   s.disc_number::bigint * 1000000 + s.track_number, s.date_added, FALSE
            FROM youtube_music.track s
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
            SELECT 'youtube_music.playlist_track:' || s.playlist_id::text || ':' ||
                s.position::text, s.playlist_id, s.song_id, s.position, s.added_at, s.disabled
            FROM youtube_music.playlist_track s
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
            FROM youtube_music.album s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET release_date=EXCLUDED.release_date
            """,
            """
            INSERT INTO core.song (id,
                                  album_id, duration_ms, disc_number, track_number,
                                  storage_object_id)
            SELECT s.id, s.album_id, s.duration_ms, s.disc_number, s.track_number,
                   s.storage_object_id
            FROM youtube_music.track s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET album_id=EXCLUDED.album_id, duration_ms=EXCLUDED.duration_ms,
                    disc_number=EXCLUDED.disc_number, track_number=EXCLUDED.track_number,
                    storage_object_id=EXCLUDED.storage_object_id
            """,
            """
            INSERT INTO core.playlist (id,
                                  description, owner_name, is_public)
            SELECT s.id, s.description, s.owner, TRUE
            FROM youtube_music.playlist s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET description=EXCLUDED.description, owner_name=EXCLUDED.owner_name,
                is_public=EXCLUDED.is_public
            """,
            """
            INSERT INTO core.media_artist (media_id,
                                  artist_key)
            SELECT s.track_id, 'youtube_music.artist:' || s.artist_id::text
            FROM youtube_music.track_artists s
            WHERE TRUE ON CONFLICT (media_id, artist_key) DO NOTHING
            """,
            """
            INSERT INTO core.media_artist (media_id,
                                  artist_key)
            SELECT s.album_id, 'youtube_music.artist:' || s.artist_id::text
            FROM youtube_music.album_artists s
            WHERE TRUE ON CONFLICT (media_id, artist_key) DO NOTHING
            """,
        ),
    ),
)
