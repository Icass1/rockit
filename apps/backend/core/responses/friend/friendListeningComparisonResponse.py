from datetime import datetime

from pydantic import BaseModel

from core.responses.statsRankedItemResponse import StatsRankedItemResponse


class FriendListeningPoint(BaseModel):
    start: datetime
    end: datetime
    myMinutes: float
    friendMinutes: float


class FriendListeningSummary(BaseModel):
    minutes: float
    currentStreak: int
    longestStreak: int
    bestMonth: datetime | None
    bestMonthMinutes: float
    topSongs: list[StatsRankedItemResponse]


class FriendListeningComparisonResponse(BaseModel):
    points: list[FriendListeningPoint]
    mine: FriendListeningSummary
    friend: FriendListeningSummary
