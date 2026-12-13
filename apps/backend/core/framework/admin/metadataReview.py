import json
from datetime import date
from typing import cast

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.contentRatingAccess import ContentRatingAccess
from core.access.coreMetadataReviewAccess import CoreMetadataReviewAccess
from core.enums.requestTypeEnum import RequestTypeEnum
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class MetadataReview:
    @staticmethod
    def changes(request_type: RequestTypeEnum, payload: str) -> Result[dict[str, str]]:
        try:
            fields = {
                RequestTypeEnum.TITLE: "title",
                RequestTypeEnum.ARTIST: "artist",
                RequestTypeEnum.ALBUM: "album",
                RequestTypeEnum.GENRE: "genre",
            }
            raw: object = (
                json.loads(payload)
                if request_type == RequestTypeEnum.METADATA
                else {fields[request_type]: payload}
            )
            if not isinstance(raw, dict) or not raw:
                raise ValueError("Empty metadata")
            allowed = {"title", "artist", "album", "genre", "releaseDate", "explicit"}
            entries = cast(dict[str, object], raw)
            if set(entries) - allowed:
                raise ValueError("Unsupported metadata field")
            changes: dict[str, str] = {}
            for key, value in entries.items():
                if key == "explicit":
                    continue
                if not isinstance(value, str) or not value.strip() or len(value) > 2000:
                    raise ValueError("Invalid metadata value")
                changes[key] = value.strip()
            if "releaseDate" in changes:
                date.fromisoformat(changes["releaseDate"])
            return Result[dict[str, str]].ok(changes)
        except (ValueError, TypeError, KeyError):
            logger.warning("Unsupported or invalid metadata proposal")
            return Result(code=ResultCode.BAD_REQUEST, message="ADMIN_METADATA_INVALID")

    @staticmethod
    async def apply_async(
        session: AsyncSession, media_id: int, changes: dict[str, str]
    ) -> Result[bool]:
        changes = dict(changes)
        genre = changes.pop("genre", None)
        if genre is not None:
            recorded = await ContentRatingAccess.record_genre_async(
                session=session, media_id=media_id, genre=genre
            )
            if recorded.is_not_ok():
                logger.warning("Cannot apply reviewed genre: %s", recorded.info())
                return recorded
        if not changes:
            return Result[bool].ok(True)

        return await CoreMetadataReviewAccess.apply_async(
            session=session, media_id=media_id, changes=changes
        )
