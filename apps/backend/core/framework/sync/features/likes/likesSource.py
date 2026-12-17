"""The media the user likes, as the client table ``likes``.

Each row is keyed by the liked media's public id. The media rows themselves come
from the media source, which keeps every liked media on the device.
"""

from collections.abc import Sequence
from typing import Any, ClassVar

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.syncAccess import SyncAccess, SyncChangeRecord, SyncLibraryRecord
from core.framework.sync.syncRegistry import register_sync_source
from core.framework.sync.syncSource import SyncContext, SyncSnapshot, SyncSource, ready_batch
from core.responses.sync.syncServerMessages import SyncRowOp
from core.types.sync.syncRows import SyncLikeRow
from logger import getLogger
from result import Result

logger = getLogger(__name__)

LIKES_TABLE = "likes"
BOOTSTRAP_BATCH_SIZE = 1000


def _media_id(row: dict[str, Any] | None, user_id: int) -> int | None:
    if row is None or row.get("user_id") != user_id:
        return None
    media_id = row.get("media_id")
    return media_id if isinstance(media_id, int) else None


def _put(record: SyncLibraryRecord) -> SyncRowOp:
    return SyncRowOp(
        table=LIKES_TABLE,
        key=record.media.public_id,
        value=SyncLikeRow(publicId=record.media.public_id, addedAt=record.added_at).model_dump(
            mode="json"
        ),
    )


class LikesSyncSource(SyncSource):
    name: ClassVar[str] = "likes"
    tables: ClassVar[tuple[str, ...]] = (LIKES_TABLE,)
    watched_tables: ClassVar[tuple[str, ...]] = ("user_liked_media",)

    async def snapshot_async(
        self, session: AsyncSession, context: SyncContext
    ) -> Result[SyncSnapshot]:
        likes = await SyncAccess.liked_media_async(session=session, user_id=context.user_id)
        if likes.is_not_ok():
            logger.error(f"Could not read likes. {likes.info()}")
            return Result[SyncSnapshot].from_result(likes)
        ops = [_put(record) for record in likes.result()]
        return Result[SyncSnapshot].ok(
            SyncSnapshot(
                totals={LIKES_TABLE: len(ops)},
                batches=[
                    ready_batch(ops=ops[start : start + BOOTSTRAP_BATCH_SIZE])
                    for start in range(0, len(ops), BOOTSTRAP_BATCH_SIZE)
                ],
            )
        )

    async def changes_async(
        self, session: AsyncSession, context: SyncContext, changes: Sequence[SyncChangeRecord]
    ) -> Result[list[SyncRowOp]]:
        touched = {
            media_id
            for change in changes
            for row in (change.row_data, change.old_data)
            if (media_id := _media_id(row, context.user_id)) is not None
        }
        if not touched:
            return Result[list[SyncRowOp]].ok([])
        liked = await SyncAccess.liked_media_async(
            session=session, user_id=context.user_id, media_ids=list(touched)
        )
        if liked.is_not_ok():
            logger.error(f"Could not read changed likes. {liked.info()}")
            return Result[list[SyncRowOp]].from_result(liked)
        ops = [_put(record) for record in liked.result()]
        unliked = touched - {record.media.id for record in liked.result()}
        if unliked:
            refs = await SyncAccess.media_refs_async(session=session, ids=list(unliked))
            if refs.is_not_ok():
                logger.error(f"Could not resolve unliked media. {refs.info()}")
                return Result[list[SyncRowOp]].from_result(refs)
            ops.extend(
                SyncRowOp(table=LIKES_TABLE, key=ref.public_id, value=None) for ref in refs.result()
            )
        return Result[list[SyncRowOp]].ok(ops)


register_sync_source(LikesSyncSource())
