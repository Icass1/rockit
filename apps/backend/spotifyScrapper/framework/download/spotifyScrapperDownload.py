import os
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from core.framework.downloader.baseDownload import BaseDownload
from core.framework.objectFiles import ObjectFiles
from logger import getLogger
from result import Result, ResultCode
from spotifyScrapper.access.db.ormModels.artist import ArtistRow
from spotifyScrapper.access.db.ormModels.track import TrackRow
from spotifyScrapper.access.spotifyScrapperAccess import SpotifyScrapperAccess
from spotifyScrapper.access.trackAccess import TrackAccess
from spotifyScrapper.framework.coreMedia import (
    update_core_async as update_spotify_scrapper_core_async,
)
from youtube.framework.youtubeDownloader import YouTubeDownloader
from youtube.framework.youtubeSearch import (
    YoutubeSearch,
    YoutubeSongQuery,
)

logger = getLogger(__name__)


class SpotifyScrapperDownload(BaseDownload):
    track_spotify_id: int
    download_url: str | None

    def __init__(
        self,
        public_id: str,
        download_id: int,
        download_group_id: int,
        user_id: int,
        track_spotify_id: int,
        download_url: str | None,
    ) -> None:
        super().__init__(
            public_id=public_id,
            download_id=download_id,
            download_group_id=download_group_id,
            user_id=user_id,
        )
        self.track_spotify_id = track_spotify_id
        self.download_url = download_url

    async def download_method_async(self, session: AsyncSession) -> ResultCode:
        logger.info(f"Downloading Spotify scrapper track with ID: {self.track_spotify_id}")

        try:
            a_result_track: Result[TrackRow] = await TrackAccess.get_track_by_id_async(
                session=session, track_id=self.track_spotify_id
            )
            if a_result_track.is_not_ok():
                logger.error(f"Error getting track: {a_result_track.message()}")
                return ResultCode(
                    code=a_result_track.code(),
                    message=f"Error getting track: {a_result_track.message()}",
                )

            track: TrackRow = a_result_track.result()

            a_result_artists: Result[
                list[ArtistRow]
            ] = await SpotifyScrapperAccess.get_artists_from_track_row_async(
                session=session, track_row=track
            )
            if a_result_artists.is_not_ok():
                logger.error(f"Error getting artists: {a_result_artists.message()}")
                return ResultCode(
                    code=ResultCode.GENERAL_ERROR,
                    message=f"Error getting artists: {a_result_artists.message()}",
                )

            artists: list[ArtistRow] = a_result_artists.result()
            artist_names: list[str] = [artist.name for artist in artists]

            self.title = track.name
            self.artist = ", ".join(artist_names)

            # Stored URLs can be old videoclip matches: revalidate before reuse.
            a_result_youtube = await YoutubeSearch.find_video_urls_async(
                song=YoutubeSongQuery(
                    title=track.name,
                    artists=artist_names,
                    album_title=track.album.name,
                    duration_ms=track.duration_ms,
                ),
                preferred_url=self.download_url or track.download_url,
            )
            if a_result_youtube.is_not_ok():
                logger.error("Song source lookup failed: %s", a_result_youtube.info())
                return ResultCode(code=a_result_youtube.code(), message=a_result_youtube.message())
            candidate_urls = a_result_youtube.result()
            youtube_url = candidate_urls[0]
            alternative_urls = candidate_urls[1:]

            filename: str = f"{track.spotify_id}_{self.download_id}"

            a_result_download: Result[
                dict[str, Any]
            ] = await YouTubeDownloader.download_as_mp3_async(
                youtube_url=youtube_url,
                download_id=self.download_id,
                public_id=self.public_id,
                title=track.name,
                artist=", ".join(artist_names),
                filename=filename,
                user_id=self.user_id,
                alternative_urls=alternative_urls,
            )

            if a_result_download.is_not_ok():
                logger.error(f"Download failed: {a_result_download.message()}")
                return ResultCode(
                    code=ResultCode.GENERAL_ERROR,
                    message=f"Download failed: {a_result_download.message()}",
                )

            downloaded_result: dict[str, Any] = a_result_download.result()
            downloaded_filename: str = downloaded_result["filepath"]
            real_duration_ms: int | None = downloaded_result.get("duration_ms")

            logger.info(f"Track downloaded successfully: {downloaded_filename}")

            object_key = f"spotify_scrapper/{track.spotify_id}.mp3"

            uploaded = await ObjectFiles.upload_download_async(
                session=session, source=downloaded_filename, key=object_key
            )
            if uploaded.is_not_ok():
                return ResultCode(code=uploaded.code(), message=uploaded.message())
            os.remove(downloaded_filename)

            # Persist the candidate that actually produced a file, which is
            # not necessarily the one the search ranked first.
            downloaded_url: str = downloaded_result.get("source_url") or youtube_url

            a_result_update = await TrackAccess.update_track_path_async(
                session=session,
                track_id=track.id,
                storage_object_id=uploaded.result().id,
                download_url=downloaded_url,
            )
            if a_result_update.is_ok():
                core_update = await update_spotify_scrapper_core_async(
                    session=session, media_ids=[track.id]
                )
                if core_update.is_not_ok():
                    logger.error("Cannot update basic core media: %s", core_update.info())
                    return ResultCode(code=core_update.code(), message=core_update.message())

            if a_result_update.is_not_ok():
                logger.error(f"Error updating track: {a_result_update.message()}")
                return ResultCode(
                    code=ResultCode.GENERAL_ERROR,
                    message=f"Error updating track: {a_result_update.message()}",
                )

            if real_duration_ms is not None:
                a_result_duration = await TrackAccess.update_track_real_duration_async(
                    session=session,
                    track_id=track.id,
                    real_duration_ms=real_duration_ms,
                )
                if a_result_duration.is_ok():
                    core_update = await update_spotify_scrapper_core_async(
                        session=session, media_ids=[track.id]
                    )
                    if core_update.is_not_ok():
                        logger.error("Cannot update basic core media: %s", core_update.info())
                        return ResultCode(code=core_update.code(), message=core_update.message())
                if a_result_duration.is_not_ok():
                    logger.error(f"Error updating real duration: {a_result_duration.message()}")
            else:
                logger.warning(
                    f"No real duration available from download result for track {track.id}"
                )

            return ResultCode(code=ResultCode.OK, message="Download completed.")

        except Exception as e:
            logger.error(f"Error in download_method_async: {e}", exc_info=True)
            return ResultCode(code=ResultCode.GENERAL_ERROR, message=f"Download error: {e}")
