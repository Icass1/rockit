from datetime import datetime

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.enums.mediaTypeEnum import MediaTypeEnum
from core.utils.safeAsyncCall import safe_async
from result import Result, ResultCode


class FriendListeningAccess:
    @staticmethod
    @safe_async
    async def get_comparison_history_async(
        session: AsyncSession,
        user_ids: tuple[int, int],
        start: datetime,
        end: datetime,
        six_hour: bool,
    ) -> Result[dict[int, dict[datetime, int]]]:
        # Only the current week needs sub-day resolution. Older rows still
        # contribute to streak and monthly records without adding chart points.
        sql = text(f"""
            SELECT listen.user_id,
                   CASE WHEN :six_hour AND listen.date_added >= :start
                        THEN date_bin(INTERVAL '6 hours', listen.date_added, :start)
                        ELSE date_trunc('day', listen.date_added, 'UTC')
                   END AS bucket,
                   SUM(listen.time_ms_end - listen.time_ms_start) AS duration_ms
            FROM core.user_media_listen_interval listen
            JOIN core.media media ON media.id = listen.media_id
            WHERE listen.user_id IN (:me, :friend)
              AND listen.date_added < :end
              AND media.media_type_key IN ({MediaTypeEnum.SONG.value}, {MediaTypeEnum.VIDEO.value})
              AND listen.time_ms_end > listen.time_ms_start
            GROUP BY listen.user_id, bucket
            ORDER BY bucket
        """)
        rows = await session.execute(
            sql,
            {
                "me": user_ids[0],
                "friend": user_ids[1],
                "start": start,
                "end": end,
                "six_hour": six_hour,
            },
        )
        history: dict[int, dict[datetime, int]] = {user_id: {} for user_id in user_ids}
        for row in rows:
            history[row.user_id][row.bucket] = int(row.duration_ms)
        return Result(code=ResultCode.OK, message="OK", result=history)
