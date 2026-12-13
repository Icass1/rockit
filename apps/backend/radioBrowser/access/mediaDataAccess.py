"""Read this provider's basic records for explicit core updates."""

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.models.mediaWriteData import (
    MediaSummaryData,
    MediaWriteData,
    StationCodecData,
    StationCountryData,
    StationData,
    StationTagData,
    StationTagLinkData,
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
            {"module": "radioBrowser", "ids": media_ids or [], "public_ids": public_ids or []},
        )
        ids = list(identities.scalars())
        ids = sorted(set(ids))
        data = MediaWriteData(media_ids=ids)
        if not ids:
            return Result[MediaWriteData].ok(data)
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS id,
                    s.name AS name,
                    NULL AS image_id,
                    '' AS provider_url
                FROM radio_browser.station s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                ORDER BY s.id FOR UPDATE OF s
                """),
            {"media_ids": ids},
        )
        data.summaries.extend(MediaSummaryData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    'radio_browser.country:' || s.id::text AS source_key,
                    s.name AS name,
                    s.country_code AS country_code
                FROM radio_browser.country s
                WHERE (s.id IN
                    (SELECT country_id
                FROM radio_browser.station
                WHERE id = ANY(CAST(:media_ids AS integer[]))))
                """),
            {"media_ids": ids},
        )
        data.countries.extend(StationCountryData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    'radio_browser.codec:' || s.id::text AS source_key,
                    s.name AS name
                FROM radio_browser.codec s
                WHERE (s.id IN
                    (SELECT codec_id
                FROM radio_browser.station
                WHERE id = ANY(CAST(:media_ids AS integer[]))))
                """),
            {"media_ids": ids},
        )
        data.codecs.extend(StationCodecData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    'radio_browser.tag:' || s.id::text AS source_key,
                    s.tag AS name
                FROM radio_browser.tag s
                WHERE (s.id IN
                    (SELECT tag_id
                FROM radio_browser.station_tag
                WHERE station_id = ANY(CAST(:media_ids AS integer[]))))
                """),
            {"media_ids": ids},
        )
        data.tags.extend(StationTagData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.id AS id,
                    s.stream_url AS stream_url,
                    s.favicon_url AS image_url,
                    s.homepage AS homepage,
                    s.bitrate AS bitrate,
                    s.geo_lat AS geo_lat,
                    s.geo_long AS geo_long,
                    'radio_browser.country:' || s.country_id::text AS country_key,
                    'radio_browser.codec:' || s.codec_id::text AS codec_key
                FROM radio_browser.station s
                WHERE (s.id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.stations.extend(StationData(**dict(row)) for row in rows.mappings())
        rows = await session.execute(
            text("""
                SELECT
                    s.station_id AS station_id,
                    'radio_browser.tag:' || s.tag_id::text AS tag_key
                FROM radio_browser.station_tag s
                WHERE (s.station_id = ANY(CAST(:media_ids AS integer[])))
                """),
            {"media_ids": ids},
        )
        data.station_tags.extend(StationTagLinkData(**dict(row)) for row in rows.mappings())
        data.playlist_ids = [playlist.id for playlist in data.playlists]
        return Result[MediaWriteData].ok(data)
