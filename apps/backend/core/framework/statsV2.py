from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.statsV2Access import StatsV2Access, StatsV2SummaryData
from core.framework.media.media import Media
from core.responses.statsHeatmapCellResponse import StatsHeatmapCellResponse
from core.responses.statsInsightsResponse import StatsInsightsResponse
from core.responses.statsMinutesEntryResponse import StatsMinutesEntryResponse
from core.responses.statsRankedItemResponse import StatsRankedItemResponse
from core.responses.statsV2SummaryResponse import StatsV2SummaryResponse
from core.responses.userStatsV2Response import UserStatsV2Response
from core.utils.statsRange import get_group_by, parse_range
from core.utils.streak import SHIELD_GOAL, SHIELD_LIMIT, StreakState
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class StatsV2:
    @staticmethod
    async def get_summary_async(
        session: AsyncSession,
        user_id: int,
        start_date: datetime,
        end_date: datetime,
        timezone_offset_minutes: int = 0,
        streak: StreakState | None = None,
    ) -> Result[StatsV2SummaryResponse]:
        """Load the shared summary without building rankings or charts."""
        summary = await StatsV2Access.get_summary_async(
            session=session, user_id=user_id, start_date=start_date, end_date=end_date
        )
        if summary.is_not_ok():
            logger.error(f"Error getting stats summary: {summary.info()}")
            return Result(code=summary.code(), message=summary.message())
        if streak is None:
            streak_result = await StatsV2Access.get_streak_state_async(
                session=session,
                user_id=user_id,
                start_date=start_date,
                end_date=end_date,
                timezone_offset_minutes=timezone_offset_minutes,
            )
            if streak_result.is_not_ok():
                return Result(code=streak_result.code(), message=streak_result.message())
            streak = streak_result.result()
        s: StatsV2SummaryData = summary.result()
        return Result[StatsV2SummaryResponse].ok(
            StatsV2SummaryResponse(
                uniqueMediasListened=s.unique_medias_listened,
                uniqueSongsListened=s.unique_songs_listened,
                uniqueVideosListened=s.unique_videos_listened,
                totalListenSessions=s.total_sessions,
                totalPlayTimeMs=s.total_play_time_ms,
                totalPlayTimeMinutes=round(s.total_play_time_minutes, 1),
                avgPlayTimePerMediaMs=round(s.avg_play_time_per_media_ms, 2),
                currentStreak=streak.current,
                streakShields=streak.shields,
                streakShieldProgress=streak.progress,
                streakShieldGoal=SHIELD_GOAL,
                streakShieldLimit=SHIELD_LIMIT,
            )
        )

    @staticmethod
    async def get_weekly_summary_async(
        session: AsyncSession, user_id: int
    ) -> Result[StatsV2SummaryResponse]:
        start, end = parse_range(range_value="7d")
        return await StatsV2.get_summary_async(
            session=session, user_id=user_id, start_date=start, end_date=end
        )

    @staticmethod
    async def get_user_stats_async(
        session: AsyncSession,
        user_id: int,
        range_value: str,
        custom_start: datetime | None = None,
        custom_end: datetime | None = None,
        timezone_offset_minutes: int = 0,
    ) -> Result[UserStatsV2Response]:
        start_date, end_date = parse_range(
            range_value=range_value,
            custom_start=custom_start,
            custom_end=custom_end,
            timezone_offset_minutes=timezone_offset_minutes,
        )
        group_by: str = get_group_by(range_value, start_date, end_date)

        if range_value == "all":
            a_first = await StatsV2Access.get_first_listen_date_async(
                session=session, user_id=user_id
            )
            if a_first.is_ok():
                first_date = a_first.result()
                if first_date is not None:
                    start_date = first_date

        try:
            streak_result = await StatsV2Access.get_streak_state_async(
                session=session,
                user_id=user_id,
                start_date=start_date,
                end_date=end_date,
                timezone_offset_minutes=timezone_offset_minutes,
            )
            if streak_result.is_not_ok():
                return Result(code=streak_result.code(), message=streak_result.message())
            streak = streak_result.result()
            summary_result = await StatsV2.get_summary_async(
                streak=streak,
                session=session,
                user_id=user_id,
                start_date=start_date,
                end_date=end_date,
                timezone_offset_minutes=timezone_offset_minutes,
            )
            if summary_result.is_not_ok():
                return Result(code=summary_result.code(), message=summary_result.message())

            minutes_result: Result[
                list[StatsMinutesEntryResponse]
            ] = await StatsV2Access.get_minutes_by_period_async(
                session=session,
                user_id=user_id,
                start_date=start_date,
                end_date=end_date,
                group_by=group_by,
                timezone_offset_minutes=timezone_offset_minutes,
            )
            top_songs_result: Result[
                list[StatsRankedItemResponse]
            ] = await StatsV2Access.get_top_songs_async(
                session=session,
                user_id=user_id,
                start_date=start_date,
                end_date=end_date,
                limit=25,
            )
            top_videos_result: Result[
                list[StatsRankedItemResponse]
            ] = await StatsV2Access.get_top_videos_async(
                session=session,
                user_id=user_id,
                start_date=start_date,
                end_date=end_date,
                limit=25,
            )
            top_artists_result: Result[
                list[StatsRankedItemResponse]
            ] = await StatsV2Access.get_top_artists_async(
                session=session,
                user_id=user_id,
                start_date=start_date,
                end_date=end_date,
                limit=25,
            )
            top_albums_result: Result[
                list[StatsRankedItemResponse]
            ] = await StatsV2Access.get_top_albums_async(
                session=session,
                user_id=user_id,
                start_date=start_date,
                end_date=end_date,
                limit=25,
            )
            heatmap_result: Result[
                list[StatsHeatmapCellResponse]
            ] = await StatsV2Access.get_heatmap_async(
                session=session,
                user_id=user_id,
                start_date=start_date,
                end_date=end_date,
                timezone_offset_minutes=timezone_offset_minutes,
            )
            dependent_results = (
                ("minutes", minutes_result),
                ("top songs", top_songs_result),
                ("top videos", top_videos_result),
                ("top artists", top_artists_result),
                ("top albums", top_albums_result),
                ("heatmap", heatmap_result),
            )
            for result_name, dependent_result in dependent_results:
                if dependent_result.is_not_ok():
                    logger.error(f"Error getting v2 stats {result_name}: {dependent_result.info()}")
                    return Result(
                        code=dependent_result.code(),
                        message=dependent_result.message(),
                    )
            insights_result: Result[StatsInsightsResponse] = await StatsV2Access.get_insights_async(
                streak=streak,
                session=session,
                user_id=user_id,
                start_date=start_date,
                end_date=end_date,
                timezone_offset_minutes=timezone_offset_minutes,
            )
            if insights_result.is_not_ok():
                logger.error(f"Error getting v2 stats insights: {insights_result.info()}")
                return Result(code=insights_result.code(), message=insights_result.message())

            response = UserStatsV2Response(
                summary=summary_result.result(),
                minutes=minutes_result.result() or [],
                topSongs=top_songs_result.result() or [],
                topVideos=top_videos_result.result() or [],
                topAlbums=top_albums_result.result() or [],
                topArtists=top_artists_result.result() or [],
                heatmap=heatmap_result.result() or [],
                insights=insights_result.result(),
            )
            return await Media.attach_stats_playables_async(session=session, response=response)
        except Exception as e:
            logger.error(f"Error getting v2 user stats: {e}", exc_info=True)
            return Result(
                code=ResultCode.GENERAL_ERROR,
                message=f"Error getting v2 user stats: {str(e)}",
            )
