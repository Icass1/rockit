from pydantic import BaseModel


class StatsV2SummaryResponse(BaseModel):
    uniqueMediasListened: int
    uniqueSongsListened: int
    uniqueVideosListened: int
    totalListenSessions: int
    totalPlayTimeMs: int
    totalPlayTimeMinutes: float
    avgPlayTimePerMediaMs: float
    currentStreak: int
    streakShields: int = 0
    streakShieldProgress: int = 0
    streakShieldLimit: int = 7
    streakShieldGoal: int = 7
