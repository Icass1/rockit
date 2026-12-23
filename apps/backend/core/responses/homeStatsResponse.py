from pydantic import BaseModel

from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from core.responses.baseVideoResponse import BaseVideoResponse
from core.responses.mediaResponse import MediaResponse


class HomeStatsResponse(BaseModel):
    songsByTimePlayed: list[BaseSongWithAlbumResponse]
    randomSongsLastMonth: list[BaseSongWithAlbumResponse]
    nostalgicMix: list[BaseSongWithAlbumResponse]
    hiddenGems: list[BaseSongWithAlbumResponse]
    communityTop: list[BaseSongWithAlbumResponse | BaseVideoResponse]
    recommendedVideos: list[BaseVideoResponse] = []
    monthlyTop: list[BaseSongWithAlbumResponse]
    moodSongs: list[BaseSongWithAlbumResponse]
    currentStreak: int = 0
    minutesListenedThisWeek: float = 0.0
    recentlyClickedMedia: list[MediaResponse] = []
