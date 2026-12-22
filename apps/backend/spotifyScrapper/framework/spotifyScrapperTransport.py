from collections.abc import Mapping

from spotify_scraper.errors import RateLimitedError
from spotify_scraper.http import AsyncTransport, Response

from core.framework.externalRecommendation.rateLimiter import RateLimiter


class SpotifyScrapperTransport:
    """Share one rate budget across Spotify hosts, including SDK batch requests."""

    def __init__(self, transport: AsyncTransport, limiter: RateLimiter) -> None:
        self._transport = transport
        self._limiter = limiter

    def cooldown_active(self) -> bool:
        return self._limiter.cooldown_remaining() > 0

    async def get(self, url: str, *, headers: Mapping[str, str] | None = None) -> Response:
        if self.cooldown_active() or not await self._limiter.acquire_async():
            raise RateLimitedError("Spotify scraper request budget unavailable")
        try:
            return await self._transport.get(url, headers=headers)
        except RateLimitedError as error:
            retry_after = (
                {"retry-after": str(error.retry_after)} if error.retry_after is not None else {}
            )
            self._limiter.update_from_response(status_code=429, headers=retry_after)
            raise

    async def aclose(self) -> None:
        await self._transport.aclose()
