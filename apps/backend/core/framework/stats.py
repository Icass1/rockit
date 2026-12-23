from datetime import UTC, datetime, timedelta

from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.collectionAccess import CollectionAccess
from core.access.notificationAccess import NotificationAccess
from core.access.recommendationAccess import RecommendationAccess
from core.access.statsAccess import StatsAccess, get_streak_days_async
from core.access.statsV2Access import StatsV2Access
from core.access.userLikedMediaAccess import UserLikedMediaAccess
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.framework.friend.notifications import notify_notifications_after_commit
from core.framework.media.media import Media
from core.responses.baseAlbumWithSongsResponse import BaseAlbumWithSongsResponse
from core.responses.basePlaylistWithoutMediasResponse import BasePlaylistWithoutMediasResponse
from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from core.responses.homeStatsResponse import HomeStatsResponse
from core.responses.mediaResponse import MediaResponse
from core.utils.streak import streak_state
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


HOME_RAIL_LIMIT = 30


class Stats:
    @staticmethod
    async def get_home_stats_async(
        session: AsyncSession,
        user_id: int,
    ) -> Result[HomeStatsResponse]:
        """Assemble home page sections from real listening data.

        Each section uses its own query — no arbitrary slicing or fake data.
        moodSongs draws on genre data supplied by providers and is empty
        for users with none.
        """

        if user_id == 0:
            popular = await RecommendationAccess.get_community_top_media_ids_async(
                session=session, exclude_media_ids=[], limit=HOME_RAIL_LIMIT
            )
            if popular.is_not_ok():
                logger.error(f"Public home lookup failed: {popular.info()}")
                return Result(code=popular.code(), message=popular.message())
            community_top = await Media.resolve_songs_and_videos_from_public_ids_async(
                session=session, public_ids=popular.result()
            )
            return Result(
                code=ResultCode.OK,
                message="OK",
                result=HomeStatsResponse(
                    songsByTimePlayed=[],
                    randomSongsLastMonth=[],
                    nostalgicMix=[],
                    hiddenGems=[],
                    communityTop=community_top,
                    monthlyTop=[],
                    moodSongs=[],
                ),
            )

        now: datetime = datetime.now(UTC)
        month_ago: datetime = now - timedelta(days=30)

        # Reuse the same recent songs for the Home row and mood exclusions.
        recent = await StatsAccess.get_recently_played_songs_async(
            session=session, user_id=user_id, limit=HOME_RAIL_LIMIT
        )
        if recent.is_not_ok():
            logger.error(f"Error getting recent listens. {recent.info()}")
        recently_played_ids = recent.result() if recent.is_ok() else []

        # --- randomSongsLastMonth: random songs from last 30 days ---
        a_random: Result[list[str]] = await StatsAccess.get_random_songs_last_month_async(
            session=session,
            user_id=user_id,
            start_date=month_ago,
            end_date=now,
            limit=30,
        )
        random_ids: list[str] = a_random.result() if a_random.is_ok() else []

        # --- monthlyTop: top songs from last 30 days ---
        a_top_month: Result[list[str]] = await StatsAccess.get_top_media_public_ids_async(
            session=session,
            user_id=user_id,
            start_date=month_ago,
            end_date=now,
            limit=15,
        )
        monthly_ids: list[str] = a_top_month.result() if a_top_month.is_ok() else []

        # --- nostalgicMix: songs played longest ago ---
        a_nostalgic: Result[list[str]] = await StatsAccess.get_least_recently_played_songs_async(
            session=session, user_id=user_id, limit=6
        )
        nostalgic_ids: list[str] = a_nostalgic.result() if a_nostalgic.is_ok() else []

        # --- hiddenGems: liked songs not played in the last 90 days ---
        ninety_days_ago: datetime = now - timedelta(days=90)

        a_played_since_90d: Result[
            list[str]
        ] = await StatsAccess.get_recently_played_songs_since_async(
            session=session,
            user_id=user_id,
            since_date=ninety_days_ago,
        )
        played_ids_since_90d: list[str] = (
            a_played_since_90d.result() if a_played_since_90d.is_ok() else []
        )

        a_liked: Result[
            list[str]
        ] = await UserLikedMediaAccess.get_user_liked_media_public_ids_async(
            session=session, user_id=user_id
        )
        all_liked_ids: list[str] = a_liked.result() if a_liked.is_ok() else []
        played_set: set[str] = set(played_ids_since_90d)
        hidden_ids: list[str] = [pid for pid in all_liked_ids if pid not in played_set][
            :HOME_RAIL_LIMIT
        ]

        # --- weekly stats (streak + minutes this week) ---
        week_ago: datetime = now - timedelta(days=7)

        a_weekly_summary = await StatsV2Access.get_summary_async(
            session=session,
            user_id=user_id,
            start_date=week_ago,
            end_date=now,
        )
        minutes_this_week: float = (
            a_weekly_summary.result().total_play_time_minutes if a_weekly_summary.is_ok() else 0.0
        )

        a_streak: Result[int] = await StatsV2Access.get_current_streak_async(
            session=session, user_id=user_id
        )
        current_streak: int = a_streak.result() if a_streak.is_ok() else 0

        # --- communityTop: top songs and videos by play count across all users
        # in the last 24 hours ---
        a_community: Result[
            list[str]
        ] = await RecommendationAccess.get_community_top_media_ids_async(
            session=session, exclude_media_ids=[], limit=HOME_RAIL_LIMIT
        )
        community_ids: list[str] = a_community.result() if a_community.is_ok() else []
        videos = await RecommendationAccess.get_home_video_ids_async(
            session=session, user_id=user_id, limit=HOME_RAIL_LIMIT
        )
        if videos.is_not_ok():
            logger.warning("Video recommendations unavailable: %s", videos.info())
        video_ids = videos.result() if videos.is_ok() else []
        resolved_media = await Media.resolve_songs_and_videos_from_public_ids_async(
            session=session, public_ids=list(dict.fromkeys(community_ids + video_ids))
        )
        by_id = {item.publicId: item for item in resolved_media}
        community_top = [by_id[pid] for pid in community_ids if pid in by_id]
        recommended_videos = [
            video
            for pid in video_ids
            if (video := by_id.get(pid)) and video.type == "video" and video.downloaded
        ]

        # --- moodSongs: random songs from the user's top genres, excluding
        # what they've played very recently (where genre data is available) ---
        a_recently_played_medias = await Media.get_medias_from_public_ids_async(
            session=session,
            public_ids=recently_played_ids,
            media_type_keys=[MediaTypeEnum.SONG],
        )
        mood_exclude_ids: list[int] = (
            [m.id for m in a_recently_played_medias.result()]
            if a_recently_played_medias.is_ok()
            else []
        )

        a_mood: Result[list[str]] = await RecommendationAccess.get_mood_song_ids_async(
            session=session,
            user_id=user_id,
            exclude_media_ids=mood_exclude_ids,
            limit=HOME_RAIL_LIMIT,
        )
        mood_ids: list[str] = a_mood.result() if a_mood.is_ok() else []

        # Resolve all unique song IDs in a single pass
        all_ids: list[str] = list(
            dict.fromkeys(
                recently_played_ids
                + random_ids
                + monthly_ids
                + nostalgic_ids
                + hidden_ids
                + mood_ids
            )
        )
        resolved_songs: list[
            BaseSongWithAlbumResponse
        ] = await Media.resolve_songs_from_public_ids_async(session=session, public_ids=all_ids)
        resolved: dict[str, BaseSongWithAlbumResponse] = {s.publicId: s for s in resolved_songs}

        a_clicked = await StatsAccess.get_recently_clicked_media_public_ids_async(
            session=session, user_id=user_id, limit=12
        )
        clicked_ids = a_clicked.result() if a_clicked.is_ok() else []
        if a_clicked.is_not_ok():
            logger.error(f"Error getting recently clicked media. {a_clicked.info()}")
        recently_clicked: list[MediaResponse] = []
        for public_id in clicked_ids:
            clicked_result = await Media.get_media_async(
                session=session, public_id=public_id, user_id=user_id
            )
            if clicked_result.is_ok():
                recently_clicked.append(clicked_result.result())
            else:
                logger.error(f"Error resolving clicked media {public_id}. {clicked_result.info()}")

        collections = [
            item.media
            for item in recently_clicked
            if isinstance(
                item.media, (BaseAlbumWithSongsResponse, BasePlaylistWithoutMediasResponse)
            )
        ]
        counts_result = await CollectionAccess.playable_counts_async(
            session=session,
            public_ids=[item.publicId for item in collections],
            user_id=user_id,
        )
        if counts_result.is_not_ok():
            logger.error(f"Error counting recently opened media. {counts_result.info()}")
            return Result(code=counts_result.code(), message=counts_result.message())
        counts = counts_result.result()
        for collection in collections:
            collection.playableCount = counts.get(collection.publicId, 0)

        def lookup(ids: list[str]) -> list[BaseSongWithAlbumResponse]:
            return [resolved[pid] for pid in ids if pid in resolved]

        return Result(
            code=ResultCode.OK,
            message="OK",
            result=HomeStatsResponse(
                recommendedVideos=recommended_videos,
                songsByTimePlayed=lookup(recently_played_ids),
                randomSongsLastMonth=lookup(random_ids),
                nostalgicMix=lookup(nostalgic_ids),
                hiddenGems=lookup(hidden_ids),
                communityTop=community_top,
                monthlyTop=lookup(monthly_ids),
                moodSongs=lookup(mood_ids),
                currentStreak=current_streak,
                minutesListenedThisWeek=minutes_this_week,
                recentlyClickedMedia=recently_clicked,
            ),
        )

    @staticmethod
    async def get_streak_async(
        session: AsyncSession,
        user_id: int,
        timezone_offset_minutes: int = 0,
    ) -> Result[int]:
        """Get current user streak count."""

        a_result = await get_streak_days_async(
            session=session, user_ids=[user_id], timezone_offset_minutes=timezone_offset_minutes
        )
        if a_result.is_not_ok():
            logger.error(f"Error getting streak. {a_result.info()}")
            return Result(code=a_result.code(), message=a_result.message())

        days, forgiven = a_result.result()
        today = (datetime.now(UTC) - timedelta(minutes=timezone_offset_minutes)).date()
        state = streak_state(days[user_id], forgiven, today)
        if state.protected_days:
            try:
                async with session.begin_nested():
                    inserted = await NotificationAccess.deliver_shield_days_async(
                        session=session, user_id=user_id, days=state.protected_days
                    )
                if inserted:
                    notify_notifications_after_commit(session, user_id)
            except SQLAlchemyError:
                logger.exception("Could not deliver streak shield notifications")
        return Result(code=ResultCode.OK, message="OK", result=state.current)
