from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.station import CoreStationRow
from core.access.mediaAccess import MediaAccess
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class CoreStationAccess:
    @staticmethod
    @safe_async
    async def create_station_async(
        session: AsyncSession,
        provider_id: int,
        provider_url: str,
        name: str,
        stream_url: str,
        image_url: str | None,
        homepage: str | None,
        bitrate: int | None,
        country: str | None,
        country_code: str | None,
        codec: str | None,
        tags: list[str],
        geo_lat: float | None,
        geo_long: float | None,
    ) -> Result[CoreStationRow]:
        """Create a radio station in core with its first values from the source."""
        media_result = await MediaAccess.create_media_async(
            session=session,
            provider_id=provider_id,
            media_type=MediaTypeEnum.RADIO,
            provider_url=provider_url,
        )
        if media_result.is_not_ok():
            logger.error(f"Failed to create the core media of a station. {media_result.info()}")
            return Result(code=media_result.code(), message=media_result.message())

        station = CoreStationRow(
            id=media_result.result().id,
            name=name,
            stream_url=stream_url,
            image_url=image_url,
            homepage=homepage,
            bitrate=bitrate,
            country=country,
            country_code=country_code,
            codec=codec,
            tags=",".join(sorted(set(tags))) if tags else None,
            geo_lat=geo_lat,
            geo_long=geo_long,
        )
        session.add(station)
        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=station)
