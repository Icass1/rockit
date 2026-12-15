from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.playlist import CorePlaylistRow
from core.access.db.ormModels.playlist_media import CorePlaylistMediaRow
from core.access.mediaAccess import MediaAccess
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


@dataclass(frozen=True)
class NewCorePlaylistEntry:
    media_id: int
    added_at: datetime


class CorePlaylistAccess:
    @staticmethod
    @safe_async
    async def create_playlist_async(
        session: AsyncSession,
        provider_id: int,
        provider_url: str,
        name: str,
        description: str | None,
        image_id: int | None,
        owner_id: int | None,
        owner_name: str | None,
        is_public: bool,
        public_id: str | None = None,
    ) -> Result[CorePlaylistRow]:
        """Create a playlist in core. Imported playlists pass the source owner's name;
        playlists made in Rockit pass the owning user. ``public_id`` is generated unless
        the caller chose one."""
        media_result = await MediaAccess.create_media_async(
            session=session,
            provider_id=provider_id,
            media_type=MediaTypeEnum.PLAYLIST,
            provider_url=provider_url,
            public_id=public_id,
        )
        if media_result.is_not_ok():
            logger.error(f"Failed to create the core media of a playlist. {media_result.info()}")
            return Result(code=media_result.code(), message=media_result.message())

        playlist = CorePlaylistRow(
            id=media_result.result().id,
            name=name,
            description=description,
            image_id=image_id,
            owner_id=owner_id,
            owner_name=owner_name,
            is_public=is_public,
        )
        session.add(playlist)
        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=playlist)

    @staticmethod
    @safe_async
    async def append_playlist_media_async(
        session: AsyncSession,
        playlist_id: int,
        entries: list[NewCorePlaylistEntry],
    ) -> Result[list[CorePlaylistMediaRow]]:
        """Add media at the end of a core playlist, in the given order."""
        last_position = (
            await session.execute(
                select(func.max(CorePlaylistMediaRow.position)).where(
                    CorePlaylistMediaRow.playlist_id == playlist_id
                )
            )
        ).scalar_one_or_none()
        next_position = 0 if last_position is None else last_position + 1
        rows = [
            CorePlaylistMediaRow(
                playlist_id=playlist_id,
                media_id=entry.media_id,
                position=next_position + offset,
                added_at=entry.added_at,
            )
            for offset, entry in enumerate(entries)
        ]
        session.add_all(rows)
        await session.flush()
        return Result(code=ResultCode.OK, message="OK", result=rows)
