from importlib import import_module
from logging import Logger
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from core.framework.provider.baseMediaProvider import BaseMediaProvider
from default.framework.default import Default
from default.framework.playlist import Playlist
from logger import getLogger
from result import Result, ResultCode

logger: Logger = getLogger(__name__)

# Registers this provider's sync mutations with the core sync engine.
import_module("default.framework.syncMutations")


class DefaultProvider(BaseMediaProvider):
    def download_concurrency_limit(self) -> int:
        return 2

    async def add_media_to_playlist_async(
        self,
        session: AsyncSession,
        playlist_public_id: str,
        user_id: int,
        media_public_id: str,
    ) -> Result[Any]:
        return await Playlist.add_media_to_playlist_async(
            session=session,
            playlist_public_id=playlist_public_id,
            user_id=user_id,
            media_public_id=media_public_id,
        )

    async def set_media_expanded_async(
        self,
        session: AsyncSession,
        user_id: int,
        playlist_public_id: str,
        media_public_id: str,
        is_expanded: bool,
    ) -> Result[bool]:
        return await Playlist.set_media_expanded_async(
            session=session,
            user_id=user_id,
            playlist_public_id=playlist_public_id,
            media_public_id=media_public_id,
            is_expanded=is_expanded,
        )

    def __init__(self) -> None:
        super().__init__()

    def set_info(self, provider_id: int, provider_name: str) -> None:
        Default.provider_name = provider_name
        Default.provider = self

        self._id = provider_id
        self._name = provider_name

    async def async_init(self, session: AsyncSession) -> None:
        await self.add_enum_contents(session=session)

    async def add_enum_contents(self, session: AsyncSession) -> None:
        """Populate provider-owned enum tables in the database."""

    async def get_media_duration_ms_async(
        self, session: AsyncSession, public_id: str
    ) -> Result[int]:
        """Get the duration of a default playlist in milliseconds."""
        return Result(code=ResultCode.OK, message="OK", result=0)


provider = DefaultProvider()
name = "Default"
