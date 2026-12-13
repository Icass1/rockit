"""One-time backfill of this provider's basic core media records."""

from core.models.databaseMigration import Migration

MIGRATIONS = (
    Migration(
        version=20,
        name="backfill_radio_browser_core_media",
        statements=(
            """
            LOCK TABLE radio_browser.codec, radio_browser.country, radio_browser.station,
                       radio_browser.station_tag, radio_browser.tag IN SHARE ROW EXCLUSIVE
                MODE
            """,
            """
            INSERT INTO core.station_country (source_key,
                                  name, country_code)
            SELECT 'radio_browser.country:' || s.id::text, s.name, s.country_code
            FROM radio_browser.country s
            WHERE TRUE ON CONFLICT (source_key) DO
                UPDATE
                SET name=EXCLUDED.name, country_code=EXCLUDED.country_code
            """,
            """
            INSERT INTO core.station_codec (source_key,
                                  name)
            SELECT 'radio_browser.codec:' || s.id::text, s.name
            FROM radio_browser.codec s
            WHERE TRUE ON CONFLICT (source_key) DO
                UPDATE
                SET name=EXCLUDED.name
            """,
            """
            INSERT INTO core.station_tag (source_key, name)
            SELECT 'radio_browser.tag:' || s.id::text, s.tag
            FROM radio_browser.tag s
            WHERE TRUE ON CONFLICT (source_key) DO
                UPDATE
                SET name=EXCLUDED.name
            """,
            """
            INSERT INTO core.media_summary (id,
                                  name, image_id, provider_url)
            SELECT s.id, s.name, NULL, ''
            FROM radio_browser.station s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                    provider_url=EXCLUDED.provider_url
            """,
            """
            INSERT INTO core.station (id,
                                  stream_url, image_url, homepage, bitrate, geo_lat,
                                  geo_long, country_key, codec_key)
            SELECT s.id, s.stream_url, s.favicon_url, s.homepage, s.bitrate, s.geo_lat,
                   s.geo_long, 'radio_browser.country:' || s.country_id::text,
                   'radio_browser.codec:' || s.codec_id::text
            FROM radio_browser.station s
            WHERE TRUE ON CONFLICT (id) DO
                UPDATE
                SET stream_url=EXCLUDED.stream_url, image_url=EXCLUDED.image_url,
                homepage=EXCLUDED.homepage,
                    bitrate=EXCLUDED.bitrate, geo_lat=EXCLUDED.geo_lat,
                geo_long=EXCLUDED.geo_long,
                    country_key=EXCLUDED.country_key, codec_key=EXCLUDED.codec_key
            """,
            """
            INSERT INTO core.station_tag_link (station_id,
                                  tag_key)
            SELECT s.station_id, 'radio_browser.tag:' || s.tag_id::text
            FROM radio_browser.station_tag s
            WHERE TRUE ON CONFLICT (station_id, tag_key) DO NOTHING
            """,
        ),
    ),
)
