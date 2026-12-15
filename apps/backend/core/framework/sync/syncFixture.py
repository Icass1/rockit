"""A synthetic large library, to measure the sync engine at the size it must handle."""

from uuid import uuid4

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.providerAccess import ProviderAccess
from core.access.syncFixtureAccess import SyncFixtureAccess, SyncFixtureCounts, SyncFixtureShape
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)

# The size every sync budget is measured against (migration plan §6.2).
LARGE_LIBRARY = SyncFixtureShape(
    artists=1_000,
    albums=3_000,
    songs=50_000,
    playlists=300,
    large_playlists=10,
    large_playlist_entries=5_000,
    playlist_entries=50,
)

# The same shape, small enough for every test run.
SMALL_LIBRARY = SyncFixtureShape(
    artists=20,
    albums=60,
    songs=1_000,
    playlists=12,
    large_playlists=2,
    large_playlist_entries=500,
    playlist_entries=10,
)

# Deployments store the full module path (``rockit.framework.provider...``).
FIXTURE_PROVIDER_MODULE = "rockit"


class SyncFixture:
    @staticmethod
    async def seed_async(
        session: AsyncSession, user_id: int, shape: SyncFixtureShape
    ) -> Result[SyncFixtureCounts]:
        """Add a synthetic library to one user's account; the caller commits."""
        providers = await ProviderAccess.get_providers(session=session)
        if providers.is_not_ok():
            logger.error(f"Could not read the providers. {providers.info()}")
            return Result[SyncFixtureCounts].from_result(providers)
        provider = next(
            (
                row
                for row in providers.result()
                if row.module.split(".")[0] == FIXTURE_PROVIDER_MODULE
            ),
            None,
        )
        if provider is None:
            logger.error("The RockIt provider is not registered; cannot seed the fixture.")
            return Result[SyncFixtureCounts](
                code=ResultCode.NOT_FOUND, message="SYNC_FIXTURE_NO_PROVIDER"
            )
        seeded = await SyncFixtureAccess.seed_async(
            session=session,
            user_id=user_id,
            tag=f"u{user_id}-{uuid4().hex[:12]}",
            provider_id=provider.id,
            shape=shape,
        )
        if seeded.is_not_ok():
            logger.error(f"Could not seed the sync fixture. {seeded.info()}")
        return seeded
