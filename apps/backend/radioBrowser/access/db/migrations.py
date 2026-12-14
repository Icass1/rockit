"""One-time copy of radio stations into the core tables.

Core then holds the editable version and radio_browser keeps the original source data.
Every statement only adds missing rows, so existing core edits are never replaced.
"""

from core.models.databaseMigration import Migration

MIGRATIONS = (
    Migration(
        version=19,
        name="copy_radio_stations_into_core",
        statements=(
            """
            INSERT INTO core.station (
                id, name, stream_url, image_url, homepage, bitrate,
                country, country_code, codec, tags, geo_lat, geo_long
            )
            SELECT s.id, s.name, s.stream_url, s.favicon_url, s.homepage, s.bitrate,
                   country.name, country.country_code, codec.name,
                   (
                       SELECT string_agg(t.tag, ',' ORDER BY t.tag)
                       FROM radio_browser.station_tag st
                       JOIN radio_browser.tag t ON t.id = st.tag_id
                       WHERE st.station_id = s.id
                   ),
                   s.geo_lat, s.geo_long
            FROM radio_browser.station s
            LEFT JOIN radio_browser.country country ON country.id = s.country_id
            LEFT JOIN radio_browser.codec codec ON codec.id = s.codec_id
            ON CONFLICT (id) DO NOTHING
            """,
            """
            UPDATE core.media m
            SET provider_url = 'https://www.radio-browser.info/station/' || s.radio_id
            FROM radio_browser.station s WHERE m.id = s.id AND m.provider_url = ''
            """,
        ),
    ),
)
