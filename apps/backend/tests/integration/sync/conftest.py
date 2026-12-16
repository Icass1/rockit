"""Use the disposable PostgreSQL fixture shared with persistence tests."""

import pytest
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker

from core.access.db import db_context
from core.access.syncSchemaAccess import SyncSchemaAccess
from core.framework.sync.syncRegistry import SyncRegistry
from tests.integration.listening_rewards.conftest import database as database


async def use_sync_engine(database: AsyncSession, monkeypatch: pytest.MonkeyPatch) -> None:
    """Point the engine's own sessions at the disposable database and install the log."""
    engine = database.bind
    assert isinstance(engine, AsyncEngine)
    monkeypatch.setattr(db_context, "engine", engine, raising=False)
    monkeypatch.setattr(
        db_context,
        "SessionLocal",
        async_sessionmaker(bind=engine, expire_on_commit=False),
        raising=False,
    )
    installed = await SyncSchemaAccess.install_async(
        engine=engine, watched_tables=SyncRegistry.watched_tables()
    )
    assert installed.is_ok(), installed.info()


@pytest.fixture
async def synced(database: AsyncSession, monkeypatch: pytest.MonkeyPatch) -> AsyncSession:
    """The disposable database, with the engine's own sessions and change log on it."""
    await use_sync_engine(database=database, monkeypatch=monkeypatch)
    return database
