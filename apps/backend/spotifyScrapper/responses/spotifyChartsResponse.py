from typing import Literal

from pydantic import BaseModel

from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from core.responses.searchResponse import BaseSearchResultsItem

SpotifyChartKey = Literal["spain", "global", "new-music-spain"]


class SpotifyChartSummary(BaseModel):
    key: SpotifyChartKey
    imageUrl: str
    sourceUrl: str


class SpotifyChartsResponse(BaseModel):
    charts: list[SpotifyChartSummary]


class SpotifyChartResponse(BaseModel):
    tracks: list[BaseSearchResultsItem]
    songs: list[BaseSongWithAlbumResponse]
