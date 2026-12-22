from datetime import UTC, date, datetime, timedelta

from sqlalchemy import bindparam, text
from sqlalchemy.ext.asyncio import AsyncSession

from config import settings
from core.access.mediaInfoCte import (
    get_artist_info_cte as _get_artist_info_cte,
)
from core.access.mediaInfoCte import (
    get_media_info_cte as _get_media_info_cte,
)
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.utils.safeAsyncCall import safe_async
from core.utils.streak import FORGIVEN_DAYS_SQL, current_streak
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class StatsAccess:
    @staticmethod
    async def get_recently_clicked_media_public_ids_async(
        session: AsyncSession, user_id: int, limit: int = 12
    ) -> Result[list[str]]:
        """Rank recently clicked media, with a small boost for repeat interest."""
        try:
            result = await session.execute(
                text("""
                    SELECT m.public_id
                    FROM core.user_media_clicked c
                    JOIN core.media m ON m.id = c.media_id
                    WHERE c.user_id = :user_id
                      AND c.date_added >= NOW() - INTERVAL '30 days'
                      AND m.media_type_key IN (2, 3, 4, 5)
                    GROUP BY m.public_id
                    ORDER BY
                      (COUNT(*) FILTER (WHERE c.date_added >= NOW() - INTERVAL '30 days'))
                        + 3 * (COUNT(*) FILTER (WHERE c.date_added >= NOW() - INTERVAL
                        '2 days')) DESC,
                      MAX(c.date_added) DESC
                    LIMIT :limit
                """),
                {"user_id": user_id, "limit": limit},
            )
            return Result(
                code=ResultCode.OK,
                message="OK",
                result=[row[0] for row in result.all()],
            )
        except Exception as e:
            logger.error(f"Error getting recently clicked media: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message="Failed to get recently clicked media",
            )

    @staticmethod
    async def get_recently_played_songs_async(
        session: AsyncSession,
        user_id: int,
        limit: int = 50,
    ) -> Result[list[str]]:
        """Get recently played song public_ids ordered by date_added DESC."""

        sql = text(f"""
        WITH {_get_media_info_cte()}
        SELECT mi.public_id
        FROM   core.user_media_listened uml
        JOIN   media_info mi ON mi.media_id = uml.media_id
        WHERE  uml.user_id = :user_id
          AND  mi.media_type_key = {MediaTypeEnum.SONG.value}
        GROUP BY mi.public_id
        ORDER BY MAX(uml.date_added) DESC
        LIMIT :limit
        """)
        rows = (
            await session.execute(
                sql,
                {
                    "user_id": user_id,
                    "limit": limit,
                },
            )
        ).fetchall()

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=[str(r.public_id) for r in rows],
        )

    @staticmethod
    async def get_recently_played_songs_since_async(
        session: AsyncSession,
        user_id: int,
        since_date: datetime,
        limit: int = 500,
    ) -> Result[list[str]]:
        """Get song public_ids played after since_date, ordered by most recent first."""

        sql = text(f"""
        WITH {_get_media_info_cte()}
        SELECT mi.public_id
        FROM   core.user_media_listened uml
        JOIN   media_info mi ON mi.media_id = uml.media_id
        WHERE  uml.user_id = :user_id
          AND  mi.media_type_key = {MediaTypeEnum.SONG.value}
          AND  uml.date_added >= :since_date
        GROUP BY mi.public_id
        ORDER BY MAX(uml.date_added) DESC
        LIMIT :limit
        """)
        rows = (
            await session.execute(
                sql,
                {
                    "user_id": user_id,
                    "since_date": since_date.astimezone(UTC),
                    "limit": limit,
                },
            )
        ).fetchall()

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=[str(r.public_id) for r in rows],
        )

    @staticmethod
    async def get_top_media_public_ids_async(
        session: AsyncSession,
        user_id: int,
        start_date: datetime,
        end_date: datetime,
        limit: int = 50,
    ) -> Result[list[str]]:
        """Get top songs and videos public_ids by play count."""

        limit_clause = f"LIMIT {limit}" if limit > 0 else ""

        sql = text(f"""
        WITH {_get_media_info_cte()},
        play_counts AS (
            SELECT uml.media_id, COUNT(*) AS play_count
            FROM   core.user_media_listened uml
            JOIN   media_info mi ON mi.media_id = uml.media_id
            WHERE  uml.user_id    = :user_id
              AND  uml.date_added >= :start_date
              AND  uml.date_added <  :end_date
              AND  mi.media_type_key IN ({MediaTypeEnum.SONG.value}, {MediaTypeEnum.VIDEO.value})
            GROUP BY uml.media_id
            ORDER BY play_count DESC
            {limit_clause}
        )
        SELECT mi.public_id
        FROM   play_counts pc
        JOIN   media_info  mi ON mi.media_id = pc.media_id
        ORDER BY pc.play_count DESC
        """)
        rows = (
            await session.execute(
                sql,
                {
                    "user_id": user_id,
                    "start_date": start_date.astimezone(UTC),
                    "end_date": end_date.astimezone(UTC),
                },
            )
        ).fetchall()

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=[str(r.public_id) for r in rows],
        )

    @staticmethod
    async def get_recently_played_media_public_ids_async(
        session: AsyncSession,
        user_id: int,
        limit: int = 50,
    ) -> Result[list[str]]:
        """Get recently played songs and videos public_ids ordered by date_added DESC."""

        sql = text(f"""
        WITH {_get_media_info_cte()}
        SELECT mi.public_id
        FROM   core.user_media_listened uml
        JOIN   media_info mi ON mi.media_id = uml.media_id
        WHERE  uml.user_id = :user_id
          AND  mi.media_type_key IN ({MediaTypeEnum.SONG.value}, {MediaTypeEnum.VIDEO.value})
        GROUP BY mi.public_id
        ORDER BY MAX(uml.date_added) DESC
        LIMIT :limit
        """)
        rows = (
            await session.execute(
                sql,
                {
                    "user_id": user_id,
                    "limit": limit,
                },
            )
        ).fetchall()

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=[str(r.public_id) for r in rows],
        )

    @staticmethod
    async def get_least_recently_played_songs_async(
        session: AsyncSession,
        user_id: int,
        limit: int = 12,
    ) -> Result[list[str]]:
        """Get song public_ids ordered by oldest last-played date ASC."""

        sql = text(f"""
        WITH {_get_media_info_cte()}
        SELECT mi.public_id
        FROM   core.user_media_listened uml
        JOIN   media_info mi ON mi.media_id = uml.media_id
        WHERE  uml.user_id = :user_id
          AND  mi.media_type_key = {MediaTypeEnum.SONG.value}
        GROUP BY mi.public_id
        ORDER BY MAX(uml.date_added) ASC
        LIMIT :limit
        """)
        rows = (
            await session.execute(
                sql,
                {
                    "user_id": user_id,
                    "limit": limit,
                },
            )
        ).fetchall()

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=[str(r.public_id) for r in rows],
        )

    @staticmethod
    async def get_random_songs_last_month_async(
        session: AsyncSession,
        user_id: int,
        start_date: datetime,
        end_date: datetime,
        limit: int = 30,
    ) -> Result[list[str]]:
        """Get a random selection of songs listened to in the given date range."""

        sql = text(f"""
        WITH {_get_media_info_cte()}
        SELECT mi.public_id
        FROM   core.user_media_listened uml
        JOIN   media_info mi ON mi.media_id = uml.media_id
        WHERE  uml.user_id = :user_id
          AND  mi.media_type_key = {MediaTypeEnum.SONG.value}
          AND  uml.date_added >= :start_date
          AND  uml.date_added <  :end_date
        GROUP BY mi.public_id
        ORDER BY random()
        LIMIT :limit
        """)
        rows = (
            await session.execute(
                sql,
                {
                    "user_id": user_id,
                    "start_date": start_date.astimezone(UTC),
                    "end_date": end_date.astimezone(UTC),
                    "limit": limit,
                },
            )
        ).fetchall()

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=[str(r.public_id) for r in rows],
        )


def get_media_info_cte() -> str:
    """Provider-independent media metadata for social activity."""
    return _get_media_info_cte()


def get_artist_info_cte() -> str:
    """Provider-independent artists for social taste comparisons."""
    return _get_artist_info_cte()


def qualifying_days_sql() -> str:
    """Split positive playback intervals at local midnight before applying the daily goal."""
    return f"""
        SELECT user_id, listen_date
        FROM (
            SELECT user_id, started_at, ended_at, started_at::date + n AS listen_date
            FROM (
                SELECT user_id, started_at,
                       started_at + duration_ms * INTERVAL '1 millisecond' AS ended_at
                FROM streak_intervals WHERE duration_ms > 0
            ) intervals
            CROSS JOIN LATERAL generate_series(
                0, (ended_at - INTERVAL '1 microsecond')::date - started_at::date
            ) AS days(n)
        ) parts
        GROUP BY user_id, listen_date
        HAVING SUM(LEAST(ended_at, listen_date + 1) - GREATEST(started_at, listen_date))
                   >= {settings.STREAK_MIN_LISTEN_SECONDS} * INTERVAL '1 second'
            OR BOOL_OR(started_at >= listen_date + 1
                   - {settings.STREAK_MIDNIGHT_GRACE_SECONDS} * INTERVAL '1 second')
    """


@safe_async
async def get_streak_days_async(
    session: AsyncSession, user_ids: list[int], timezone_offset_minutes: int = 0
) -> Result[tuple[dict[int, set[date]], frozenset[date]]]:
    sql = text(f"""
        WITH streak_intervals AS (
            SELECT user_id,
                   (date_added AT TIME ZONE 'UTC') - :offset * INTERVAL '1 minute' AS started_at,
                   time_ms_end::bigint - time_ms_start AS duration_ms
            FROM core.user_media_listen_interval WHERE user_id IN :user_ids
        )
        {qualifying_days_sql()}
        UNION ALL
        SELECT NULL::int, forgiven.day FROM ({FORGIVEN_DAYS_SQL}) forgiven
    """).bindparams(bindparam("user_ids", expanding=True))
    rows = await session.execute(sql, {"user_ids": user_ids, "offset": timezone_offset_minutes})
    days: dict[int, set[date]] = {uid: set() for uid in user_ids}
    forgiven: set[date] = set()
    for uid, day in rows:
        if uid is None:
            forgiven.add(day)
        else:
            days[uid].add(day)
    return Result(code=ResultCode.OK, message="OK", result=(days, frozenset(forgiven)))


async def get_streaks_for_users_async(
    session: AsyncSession, user_ids: list[int], timezone_offset_minutes: int = 0
) -> Result[dict[int, int]]:
    result = await get_streak_days_async(
        session=session, user_ids=user_ids, timezone_offset_minutes=timezone_offset_minutes
    )
    if result.is_not_ok():
        return Result(code=result.code(), message=result.message())
    days, forgiven = result.result()
    today = (datetime.now(UTC) - timedelta(minutes=timezone_offset_minutes)).date()
    streaks = {
        uid: current_streak(listen_days=d, forgiven_days=forgiven, today=today)
        for uid, d in days.items()
    }
    return Result(code=ResultCode.OK, message="OK", result=streaks)
