"""Explicit core updates called by this provider's write operations."""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.utils.safeAsyncCall import safe_async
from result import Result


class CoreMediaAccess:
    @staticmethod
    @safe_async
    async def update_async(session: AsyncSession, media_ids: list[int]) -> Result[bool]:
        """Copy the changed provider records to core in the caller's transaction."""
        if not media_ids:
            return Result[bool].ok(True)
        await session.flush()
        # Serialize relationship replacements for the same media record.
        await session.execute(
            text(
                "SELECT id FROM core.media WHERE id = ANY(CAST(:media_ids AS integer[])) "
                "ORDER BY id FOR UPDATE"
            ),
            {"media_ids": media_ids},
        )
        await session.execute(
            text(
                """
                DELETE
                FROM core.station_tag_link
                WHERE station_id = ANY(CAST(:media_ids AS integer[]))
                """
            ),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.station_country (source_key,
                                      name, country_code)
                SELECT 'radio_browser.country:' || s.id::text, s.name, s.country_code
                FROM radio_browser.country s
                WHERE (s.id IN
                           (SELECT country_id
                            FROM radio_browser.station
                            WHERE id = ANY(CAST(:media_ids AS integer[])))) ON CONFLICT
                    (source_key) DO
                    UPDATE
                    SET name=EXCLUDED.name, country_code=EXCLUDED.country_code
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.station_codec (source_key,
                                      name)
                SELECT 'radio_browser.codec:' || s.id::text, s.name
                FROM radio_browser.codec s
                WHERE (s.id IN
                           (SELECT codec_id
                            FROM radio_browser.station
                            WHERE id = ANY(CAST(:media_ids AS integer[])))) ON CONFLICT
                    (source_key) DO
                    UPDATE
                    SET name=EXCLUDED.name
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.station_tag (source_key, name)
                SELECT 'radio_browser.tag:' || s.id::text, s.tag
                FROM radio_browser.tag s
                WHERE (s.id IN
                           (SELECT tag_id
                            FROM radio_browser.station_tag
                            WHERE station_id = ANY(CAST(:media_ids AS integer[])))) ON CONFLICT
                    (source_key) DO
                    UPDATE
                    SET name=EXCLUDED.name
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.media_summary (id,
                                      name, image_id, provider_url)
                SELECT s.id, s.name, NULL, ''
                FROM radio_browser.station s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (id) DO
                    UPDATE
                    SET name=EXCLUDED.name, image_id=EXCLUDED.image_id,
                        provider_url=EXCLUDED.provider_url
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.station (id,
                                      stream_url, image_url, homepage, bitrate, geo_lat,
                                      geo_long, country_key, codec_key)
                SELECT s.id, s.stream_url, s.favicon_url, s.homepage, s.bitrate, s.geo_lat,
                       s.geo_long, 'radio_browser.country:' || s.country_id::text,
                       'radio_browser.codec:' || s.codec_id::text
                FROM radio_browser.station s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (id) DO
                    UPDATE
                    SET stream_url=EXCLUDED.stream_url, image_url=EXCLUDED.image_url,
                    homepage=EXCLUDED.homepage,
                        bitrate=EXCLUDED.bitrate, geo_lat=EXCLUDED.geo_lat,
                    geo_long=EXCLUDED.geo_long,
                        country_key=EXCLUDED.country_key, codec_key=EXCLUDED.codec_key
                """),
            {"media_ids": media_ids},
        )
        await session.execute(
            text("""
                INSERT INTO core.station_tag_link (station_id,
                                      tag_key)
                SELECT s.station_id, 'radio_browser.tag:' || s.tag_id::text
                FROM radio_browser.station_tag s
                WHERE (s.station_id = ANY(CAST(:media_ids AS integer[]))) ON CONFLICT (station_id,
                                                                                       tag_key) DO
                    NOTHING
                """),
            {"media_ids": media_ids},
        )
        return Result[bool].ok(True)
