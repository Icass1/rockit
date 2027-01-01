"""A provider whose downloads are controlled by the test instead of by a website."""

import asyncio
from collections.abc import Awaitable, Callable

from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.coreSongAccess import CoreSongAccess
from core.access.db import db_context
from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.song import CoreSongRow
from core.framework.downloader.baseDownload import BaseDownload
from core.framework.objectFiles import ObjectFiles
from core.framework.provider.baseMediaProvider import BaseMediaProvider
from result import Result, ResultCode

Transfer = Callable[[BaseDownload], Awaitable[bytes | ResultCode]]


class _FakeDownload(BaseDownload):
    transfer: Transfer

    async def download_method_async(self, session: AsyncSession) -> ResultCode:
        data = await self.transfer(self)
        if isinstance(data, ResultCode):
            return data
        source = f"/tmp/rockit-fake-{self.download_id}.mp3"
        with open(source, "wb") as file:
            file.write(data)
        stored = await ObjectFiles.upload_async(
            session=session, source=source, key=f"songs/{self.download_id}-{len(data)}.mp3"
        )
        assert stored.is_ok(), stored.info()
        await session.execute(
            update(CoreSongRow)
            .where(
                CoreSongRow.id.in_(
                    CoreMediaRow.__table__.select()
                    .with_only_columns(CoreMediaRow.id)
                    .where(CoreMediaRow.public_id == self.public_id)
                )
            )
            .values(storage_object_id=stored.result().id)
        )
        return ResultCode(code=ResultCode.OK, message="OK")


class FakeProvider(BaseMediaProvider):
    def __init__(self) -> None:
        super().__init__()
        self.set_info(provider_id=1, provider_name="Source 1")
        self.concurrency = 1
        self.started: list[str] = []
        self.transfer: Transfer = self.succeed_async

    def download_concurrency_limit(self) -> int:
        return self.concurrency

    @staticmethod
    async def succeed_async(download: BaseDownload) -> bytes:
        return b"audio"

    @staticmethod
    async def block_async(download: BaseDownload) -> bytes:
        await asyncio.Event().wait()
        return b""

    async def start_download_async(
        self,
        session: AsyncSession,
        public_id: str,
        download_id: int,
        download_group_id: int,
        user_id: int,
    ) -> Result[BaseDownload]:
        self.started.append(public_id)
        download = _FakeDownload(
            public_id=public_id,
            download_id=download_id,
            download_group_id=download_group_id,
            user_id=user_id,
        )
        download.title = f"Title of {public_id}"
        download.transfer = self.transfer
        return Result(code=ResultCode.OK, message="OK", result=download)


async def create_song(number: int, provider_id: int = 1) -> str:
    async with db_context.session_scope_async() as session:
        created = await CoreSongAccess.create_song_async(
            session=session,
            provider_id=provider_id,
            provider_url="",
            name=f"Song {number}",
            album_id=None,
            duration_ms=1000,
            disc_number=1,
            track_number=number,
            image_id=None,
            artist_ids=[],
            storage_object_id=None,
        )
        assert created.is_ok(), created.info()
        media = await session.get(CoreMediaRow, created.result().id)
        assert media is not None
        return media.public_id
