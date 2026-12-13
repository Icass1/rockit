"""Optional provider enrichment never changes or gates the core summary."""

import asyncio
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db import db_context
from core.access.mediaAccess import MediaAccess
from core.framework import providers
from core.framework.media.catalog import Catalog
from core.responses.mediaDetailsResponse import MediaDetailsResponse
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class MediaDetails:
    @staticmethod
    async def get_async(
        session: AsyncSession,
        public_id: str,
        user_id: int,
        session_scope: Callable[[], AbstractAsyncContextManager[AsyncSession]] | None = None,
    ) -> Result[MediaDetailsResponse]:
        """Authorize in core before requesting optional provider metadata."""
        summary = await Catalog.summaries_async(
            session=session, public_ids=[public_id], user_id=user_id
        )
        if summary.is_not_ok():
            logger.error("Provider detail authorization failed: %s", summary.info())
            return Result[MediaDetailsResponse].from_result(summary)
        if public_id not in summary.result():
            logger.warning("Provider detail target not found or inaccessible")
            return Result(code=ResultCode.NOT_FOUND, message="Media not found")
        identity = await MediaAccess.get_media_from_public_id_async(
            session=session, public_id=public_id, media_type_keys=None
        )
        if identity.is_not_ok():
            logger.error("Provider detail identity failed: %s", identity.info())
            return Result[MediaDetailsResponse].from_result(identity)
        row = identity.result()
        provider = providers.find_media_provider(provider_id=row.provider_id)
        if provider is None:
            return Result[MediaDetailsResponse].ok(MediaDetailsResponse())
        scope = session_scope or db_context.session_scope_async
        try:
            # Provider enrichment may call remote services and write provider caches. It runs
            # in its own transaction so a timeout that interrupts a statement cannot leave the
            # request transaction unusable or hold it open while waiting on the provider.
            async with asyncio.timeout(5), scope() as detail_session:
                details = await provider.get_details_async(
                    session=detail_session,
                    public_id=public_id,
                    media_type_key=row.media_type_key,
                    user_id=user_id,
                )
                if details.is_not_ok():
                    logger.warning("Provider detail lookup failed: %s", details.info())
                    await detail_session.rollback()
                    return Result[MediaDetailsResponse].ok(
                        MediaDetailsResponse(status="unavailable")
                    )
        except (TimeoutError, SQLAlchemyError):
            logger.warning("Provider detail lookup failed or timed out", exc_info=True)
            return Result[MediaDetailsResponse].ok(MediaDetailsResponse(status="error"))
        return Result[MediaDetailsResponse].ok(
            MediaDetailsResponse(status="ready", details=details.result())
        )
