from core.responses.baseAlbumWithSongsResponse import BaseAlbumWithSongsResponse


class YoutubeMusicAlbumResponse(BaseAlbumWithSongsResponse):
    youtubeId: str | None
    year: int | None = None
