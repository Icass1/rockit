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

_MAX_VALUE_LENGTH = 2000
_MAX_ARTISTS = 50


class MetadataReview:
    @staticmethod
    def _artist_names(value: object) -> list[str]:
        """Normalize an artist proposal to unique, ordered names.

        A list holds one name per artist, so names may contain commas. A plain
        string is the legacy comma-separated form.
        """
        if isinstance(value, str):
            parts: list[object] = list(value.split(","))
        elif isinstance(value, list):
            parts = cast(list[object], value)
        else:
            raise ValueError("Invalid artist value")
        names: list[str] = []
        for part in parts:
            if not isinstance(part, str) or len(part) > _MAX_VALUE_LENGTH:
                raise ValueError("Invalid artist name")
            if part.strip():
                names.append(part.strip())
        names = list(dict.fromkeys(names))
        if not names or len(names) > _MAX_ARTISTS:
            raise ValueError("Invalid artist list")
        return names

    @staticmethod
    def changes(request_type: RequestTypeEnum, payload: str) -> Result[dict[str, str | list[str]]]:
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
            changes: dict[str, str | list[str]] = {}
            for key, value in entries.items():
                if key == "explicit":
                    continue
                if key == "artist":
                    changes[key] = MetadataReview._artist_names(value=value)
                    continue
                if (
                    not isinstance(value, str)
                    or not value.strip()
                    or len(value) > _MAX_VALUE_LENGTH
                ):
                    raise ValueError("Invalid metadata value")
                changes[key] = value.strip()
            release_date = changes.get("releaseDate")
            if isinstance(release_date, str):
                date.fromisoformat(release_date)
            return Result[dict[str, str | list[str]]].ok(changes)
        except (ValueError, TypeError, KeyError):
            logger.warning("Unsupported or invalid metadata proposal")
            return Result(code=ResultCode.BAD_REQUEST, message="ADMIN_METADATA_INVALID")

    @staticmethod
    async def apply_async(
        session: AsyncSession, media_id: int, changes: dict[str, str | list[str]]
    ) -> Result[bool]:
        changes = dict(changes)
        genre = changes.pop("genre", None)
        if isinstance(genre, str):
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
