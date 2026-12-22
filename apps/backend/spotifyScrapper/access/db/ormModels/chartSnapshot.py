from datetime import datetime
from typing import Any

from sqlalchemy import DateTime, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from spotifyScrapper.access.db.base import SpotifyScrapperBase


class SpotifyChartSnapshotRow(SpotifyScrapperBase):
    __tablename__ = "chart_snapshot"
    __table_args__ = {"schema": "spotify_scrapper"}

    playlist_id: Mapped[str] = mapped_column(String(22), primary_key=True)
    next_refresh_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    cover: Mapped[str] = mapped_column(Text, nullable=False, default="")
    tracks: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, nullable=False, default=list)

    def __init__(
        self,
        playlist_id: str,
        next_refresh_at: datetime,
        cover: str = "",
        tracks: list[dict[str, Any]] | None = None,
    ) -> None:
        kwargs: dict[str, datetime | list[dict[str, Any]] | str] = {}
        kwargs["playlist_id"] = playlist_id
        kwargs["next_refresh_at"] = next_refresh_at
        kwargs["cover"] = cover
        if tracks is not None:
            kwargs["tracks"] = tracks
        for k, v in kwargs.items():
            setattr(self, k, v)
