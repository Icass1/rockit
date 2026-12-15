from logging import Logger
from random import randint, shuffle
from typing import Literal

from sqlalchemy import Result as DBResult
from sqlalchemy import Select, case, delete, func, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.user import UserRow
from core.access.db.ormModels.user_queue import UserQueueRow
from core.enums.queueTypeEnum import QueueTypeEnum
from core.framework.models.queue import QueueItem
from core.models.queueTimeBounds import QueueTimeBounds
from core.utils.safeAsyncCall import safe_async
from logger import getLogger
from result import Result, ResultCode

logger: Logger = getLogger(__name__)


class UserQueueAccess:
    @staticmethod
    @safe_async
    async def change_queue_type_async(
        session: AsyncSession, user_id: int, queue_type: QueueTypeEnum
    ) -> Result[bool]:
        """Switch queue order atomically, rerolling the random order on activation."""
        user = (
            await session.execute(
                select(UserRow.queue_type_key, UserRow.current_queue_id)
                .where(UserRow.id == user_id)
                .with_for_update()
            )
        ).one_or_none()
        if user is None:
            return Result(code=ResultCode.NOT_FOUND, message="User not found")

        if user.queue_type_key != queue_type.value:
            if queue_type is QueueTypeEnum.RANDOM:
                await UserQueueAccess._reshuffle_async(
                    session=session, user_id=user_id, current_id=user.current_queue_id
                )
            await session.execute(
                update(UserRow).where(UserRow.id == user_id).values(queue_type_key=queue_type.value)
            )
        await session.commit()
        return Result[bool].ok(True)

    @staticmethod
    async def _reshuffle_async(session: AsyncSession, user_id: int, current_id: int | None) -> None:
        rows = (
            await session.execute(
                select(UserQueueRow.queue_id, UserQueueRow.random_index)
                .where(UserQueueRow.user_id == user_id)
                .order_by(UserQueueRow.random_index)
            )
        ).all()
        if len(rows) < 2:
            return

        previous = [row.queue_id for row in rows]
        remaining = [queue_id for queue_id in previous if queue_id != current_id]
        shuffle(remaining)
        start = [current_id] if current_id is not None and current_id in previous else []
        if start + remaining == previous and len(remaining) > 1:
            remaining[0], remaining[1] = remaining[1], remaining[0]

        # Move the old indexes out of the way before writing the new permutation.
        offset = max(rows[-1].random_index + 1, len(rows))
        await session.execute(
            update(UserQueueRow)
            .where(UserQueueRow.user_id == user_id)
            .values(random_index=UserQueueRow.random_index + offset)
        )
        indexes = list(enumerate(start + remaining))
        for offset in range(0, len(indexes), 500):
            batch = {queue_id: index for index, queue_id in indexes[offset : offset + 500]}
            await session.execute(
                update(UserQueueRow)
                .where(UserQueueRow.user_id == user_id, UserQueueRow.queue_id.in_(batch))
                .values(random_index=case(batch, value=UserQueueRow.queue_id))
            )

    @staticmethod
    @safe_async
    async def insert_queue_items_async(
        session: AsyncSession,
        user_id: int,
        media_ids: list[int],
        list_media_id: int | None,
        position: Literal["TOP", "NEXT", "RANDOM", "END"],
        time_bounds: list[QueueTimeBounds] | None = None,
    ) -> Result[bool]:
        """Insert a batch without reading or replacing existing queue rows."""
        user_result = await session.execute(
            select(UserRow).where(UserRow.id == user_id).with_for_update()
        )
        user = user_result.scalar_one_or_none()
        if user is None:
            logger.error("Queue insert user not found")
            return Result(code=ResultCode.NOT_FOUND, message="User not found")
        maxima = (
            await session.execute(
                select(
                    func.max(UserQueueRow.queue_id),
                    func.max(UserQueueRow.sorted_index),
                    func.max(UserQueueRow.random_index),
                ).where(UserQueueRow.user_id == user_id)
            )
        ).one()
        next_id = int(maxima[0]) + 1 if maxima[0] is not None else 0
        total = int(maxima[1]) + 1 if maxima[1] is not None else 0
        current_result = await session.execute(
            select(UserQueueRow.sorted_index, UserQueueRow.random_index).where(
                UserQueueRow.user_id == user_id,
                UserQueueRow.queue_id == user.current_queue_id,
            )
        )
        current = current_result.one_or_none()
        starts: list[int] = []
        for column, current_index in [
            (UserQueueRow.sorted_index, current[0] if current else None),
            (UserQueueRow.random_index, current[1] if current else None),
        ]:
            start = total
            if position == "TOP":
                start = 0
            elif position in ("NEXT", "RANDOM") and current_index is not None:
                start = int(current_index) + 1
            if position == "RANDOM":
                start = randint(start, total)
            starts.append(start)
            # Vacate the original index range first to respect unique constraints.
            temporary_offset = total + len(media_ids)
            await session.execute(
                update(UserQueueRow)
                .where(
                    UserQueueRow.user_id == user_id,
                    column >= start,
                )
                .values({column.key: column + temporary_offset})
            )
            await session.execute(
                update(UserQueueRow)
                .where(
                    UserQueueRow.user_id == user_id,
                    column >= temporary_offset,
                )
                .values({column.key: column - temporary_offset + len(media_ids)})
            )
        session.add_all(
            [
                UserQueueRow(
                    user_id=user_id,
                    media_id=media_id,
                    list_media_id=list_media_id,
                    queue_id=next_id + index,
                    sorted_index=starts[0] + index,
                    random_index=starts[1] + index,
                    start_time_ms=time_bounds[index].startTimeMs if time_bounds else None,
                    end_time_ms=time_bounds[index].endTimeMs if time_bounds else None,
                )
                for index, media_id in enumerate(media_ids)
            ]
        )
        await session.commit()
        return Result(code=ResultCode.OK, message="OK", result=True)

    @staticmethod
    @safe_async
    async def move_queue_item_async(
        session: AsyncSession,
        user_id: int,
        media_public_id: str,
        source_index: int,
        destination_index: int,
        queue_type: QueueTypeEnum,
    ) -> Result[bool]:
        """Move one queue occurrence and shift affected indexes atomically."""
        user_result = await session.execute(
            select(UserRow).where(UserRow.id == user_id).with_for_update()
        )
        if user_result.scalar_one_or_none() is None:
            return Result(code=ResultCode.NOT_FOUND, message="User not found")

        index_column = (
            UserQueueRow.random_index
            if queue_type == QueueTypeEnum.RANDOM
            else UserQueueRow.sorted_index
        )
        source_result = await session.execute(
            select(UserQueueRow)
            .join(CoreMediaRow, CoreMediaRow.id == UserQueueRow.media_id)
            .where(
                UserQueueRow.user_id == user_id,
                index_column == source_index,
                CoreMediaRow.public_id == media_public_id,
            )
            .with_for_update()
        )
        source = source_result.scalar_one_or_none()
        if source is None:
            return Result(code=ResultCode.NOT_FOUND, message="Queue item not found")

        max_index = await session.scalar(
            select(func.max(index_column)).where(UserQueueRow.user_id == user_id)
        )
        if max_index is None or destination_index > max_index:
            return Result(code=ResultCode.NOT_FOUND, message="Queue position not found")
        if source_index == destination_index:
            return Result(code=ResultCode.OK, message="OK", result=True)

        queue_id = source.queue_id
        offset = int(max_index) + 1
        temporary_index = source_index + offset
        await session.execute(
            update(UserQueueRow)
            .where(UserQueueRow.user_id == user_id, UserQueueRow.queue_id == queue_id)
            .values({index_column.key: temporary_index})
        )

        if source_index < destination_index:
            await session.execute(
                update(UserQueueRow)
                .where(
                    UserQueueRow.user_id == user_id,
                    index_column > source_index,
                    index_column <= destination_index,
                )
                .values({index_column.key: index_column + offset})
            )
            await session.execute(
                update(UserQueueRow)
                .where(
                    UserQueueRow.user_id == user_id,
                    index_column > temporary_index,
                    index_column <= destination_index + offset,
                )
                .values({index_column.key: index_column - offset - 1})
            )
        else:
            await session.execute(
                update(UserQueueRow)
                .where(
                    UserQueueRow.user_id == user_id,
                    index_column >= destination_index,
                    index_column < source_index,
                )
                .values({index_column.key: index_column + offset})
            )
            await session.execute(
                update(UserQueueRow)
                .where(
                    UserQueueRow.user_id == user_id,
                    index_column >= destination_index + offset,
                    index_column < temporary_index,
                )
                .values({index_column.key: index_column - offset + 1})
            )

        await session.execute(
            update(UserQueueRow)
            .where(UserQueueRow.user_id == user_id, UserQueueRow.queue_id == queue_id)
            .values({index_column.key: destination_index})
        )
        await session.commit()
        return Result(code=ResultCode.OK, message="OK", result=True)

    @staticmethod
    @safe_async
    async def remove_queue_item_async(
        session: AsyncSession,
        user_id: int,
        media_public_id: str,
        sorted_index: int,
    ) -> Result[bool]:
        """Remove one queue occurrence without loading the rest of the queue."""
        user_result = await session.execute(
            select(UserRow).where(UserRow.id == user_id).with_for_update()
        )
        user = user_result.scalar_one_or_none()
        if user is None:
            return Result(code=ResultCode.NOT_FOUND, message="User not found")

        item_stmt = (
            select(UserQueueRow)
            .join(CoreMediaRow, CoreMediaRow.id == UserQueueRow.media_id)
            .where(
                UserQueueRow.user_id == user_id,
                UserQueueRow.sorted_index == sorted_index,
                CoreMediaRow.public_id == media_public_id,
            )
            .with_for_update()
        )
        item_result = await session.execute(item_stmt)
        item = item_result.scalar_one_or_none()
        if item is None:
            return Result(
                code=ResultCode.NOT_FOUND,
                message="Queue item not found",
            )
        removed_queue_id = item.queue_id
        removed_sorted_index = item.sorted_index
        removed_random_index = item.random_index

        if user.current_queue_id == removed_queue_id:
            next_queue_id = await session.scalar(
                select(UserQueueRow.queue_id)
                .where(
                    UserQueueRow.user_id == user_id,
                    UserQueueRow.sorted_index > removed_sorted_index,
                )
                .order_by(UserQueueRow.sorted_index.asc())
                .limit(1)
            )
            if next_queue_id is None:
                next_queue_id = await session.scalar(
                    select(UserQueueRow.queue_id)
                    .where(
                        UserQueueRow.user_id == user_id,
                        UserQueueRow.sorted_index < removed_sorted_index,
                    )
                    .order_by(UserQueueRow.sorted_index.desc())
                    .limit(1)
                )
            user.current_queue_id = next_queue_id

        await session.execute(
            delete(UserQueueRow).where(
                UserQueueRow.user_id == user_id,
                UserQueueRow.queue_id == removed_queue_id,
            )
        )

        sorted_offset = await session.scalar(
            select(func.max(UserQueueRow.sorted_index)).where(UserQueueRow.user_id == user_id)
        )
        random_offset = await session.scalar(
            select(func.max(UserQueueRow.random_index)).where(UserQueueRow.user_id == user_id)
        )
        if sorted_offset is not None:
            sorted_offset += 1
            await session.execute(
                update(UserQueueRow)
                .where(
                    UserQueueRow.user_id == user_id,
                    UserQueueRow.sorted_index > removed_sorted_index,
                )
                .values(sorted_index=UserQueueRow.sorted_index + sorted_offset)
            )
            await session.execute(
                update(UserQueueRow)
                .where(
                    UserQueueRow.user_id == user_id,
                    UserQueueRow.sorted_index > removed_sorted_index + sorted_offset,
                )
                .values(sorted_index=UserQueueRow.sorted_index - sorted_offset - 1)
            )
        if random_offset is not None:
            random_offset += 1
            await session.execute(
                update(UserQueueRow)
                .where(
                    UserQueueRow.user_id == user_id,
                    UserQueueRow.random_index > removed_random_index,
                )
                .values(random_index=UserQueueRow.random_index + random_offset)
            )
            await session.execute(
                update(UserQueueRow)
                .where(
                    UserQueueRow.user_id == user_id,
                    UserQueueRow.random_index > removed_random_index + random_offset,
                )
                .values(random_index=UserQueueRow.random_index - random_offset - 1)
            )

        await session.commit()
        return Result(code=ResultCode.OK, message="OK", result=True)

    @staticmethod
    async def get_user_queue_page_async(
        session: AsyncSession,
        user_id: int,
        queue_type: QueueTypeEnum,
        current_queue_id: int | None,
        offset: int | None,
        limit: int,
    ) -> Result[tuple[list[UserQueueRow], int, int]]:
        """Load one ordered page of queue items and the current queue size."""
        try:
            order_column = (
                UserQueueRow.random_index
                if queue_type == QueueTypeEnum.RANDOM
                else UserQueueRow.sorted_index
            )
            count_stmt = select(func.count()).where(UserQueueRow.user_id == user_id)
            total = int(await session.scalar(count_stmt) or 0)

            page_offset = offset
            if page_offset is None:
                page_offset = 0
                if current_queue_id is not None:
                    current_position_stmt = select(order_column).where(
                        UserQueueRow.user_id == user_id,
                        UserQueueRow.queue_id == current_queue_id,
                    )
                    current_position = await session.scalar(current_position_stmt)
                    if current_position is not None:
                        page_offset = max(0, int(current_position) - limit // 4)

            stmt: Select[tuple[UserQueueRow]] = (
                select(UserQueueRow)
                .options(selectinload(UserQueueRow.media))
                .where(UserQueueRow.user_id == user_id)
                .order_by(order_column)
                .offset(page_offset)
                .limit(limit)
            )
            result: DBResult[tuple[UserQueueRow]] = await session.execute(statement=stmt)
            queue_items: list[UserQueueRow] = list(result.scalars().all())

            return Result(
                code=ResultCode.OK,
                message="OK",
                result=(queue_items, total, page_offset),
            )

        except Exception as e:
            logger.error(f"Error in get_user_queue_page_async: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to get user queue page: {e}",
            )

    @staticmethod
    @safe_async
    async def save_user_queue_async(
        session: AsyncSession,
        user_id: int,
        queue_items: list[QueueItem],
        reset_current_queue_id: bool = False,
        expected_current_queue_id: int | None = None,
    ) -> Result[bool]:
        """Save the user's queue. Replaces existing queue for the given type.

        If ``reset_current_queue_id`` is set, the stored current queue id is
        cleared when it still equals ``expected_current_queue_id``. The
        conditional WHERE keeps the reset atomic with the replace and avoids
        clobbering a concurrent ``current_media`` update.
        """
        delete_stmt = delete(UserQueueRow).where(UserQueueRow.user_id == user_id)
        await session.execute(delete_stmt)

        for item in queue_items:
            user_queue = UserQueueRow(
                user_id=user_id,
                media_id=item.media_id,
                list_media_id=item.list_id,
                queue_id=item.queue_id,
                sorted_index=item.sorted_index,
                random_index=item.random_index,
                start_time_ms=item.start_time_ms,
                end_time_ms=item.end_time_ms,
            )
            session.add(instance=user_queue)

        if reset_current_queue_id:
            reset_stmt = (
                update(UserRow)
                .where(UserRow.id == user_id)
                .where(UserRow.current_queue_id == expected_current_queue_id)
                .values(current_queue_id=None)
            )
            await session.execute(reset_stmt)

        await session.commit()

        return Result(code=ResultCode.OK, message="OK", result=True)

    @staticmethod
    async def clear_user_queue(session: AsyncSession, user_id: int) -> Result[bool]:
        """Clear all queue items for a user."""
        try:
            delete_stmt = delete(UserQueueRow).where(
                UserQueueRow.user_id == user_id,
            )
            await session.execute(delete_stmt)
            await session.commit()

            return Result(code=ResultCode.OK, message="OK", result=True)

        except Exception as e:
            logger.error(f"Error in clear_user_queue: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to clear user queue: {e}",
            )

    @staticmethod
    async def get_queue_item_by_queue_id(
        session: AsyncSession,
        user_id: int,
        queue_id: int,
    ) -> Result[UserQueueRow]:
        """Get a queue item by its queue_id for a user."""
        try:
            stmt: Select[tuple[UserQueueRow]] = (
                select(UserQueueRow)
                .options(selectinload(UserQueueRow.media))
                .where(UserQueueRow.user_id == user_id)
                .where(UserQueueRow.queue_id == queue_id)
            )
            result: DBResult[tuple[UserQueueRow]] = await session.execute(statement=stmt)
            queue_item: UserQueueRow | None = result.scalar_one_or_none()

            if queue_item is None:
                return Result(
                    code=ResultCode.NOT_FOUND,
                    message="Queue item not found",
                )

            return Result(code=ResultCode.OK, message="OK", result=queue_item)

        except Exception as e:
            logger.error(f"Error in get_queue_item_by_queue_id: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Failed to get queue item: {e}",
            )
