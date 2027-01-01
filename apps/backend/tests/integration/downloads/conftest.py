"""A disposable database reached through db_context, as the separate processes use it."""

import os
from collections.abc import AsyncIterator
from typing import TYPE_CHECKING
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from sqlalchemy import insert, text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from tests.fake_object_store import FakeObjectStore

if TYPE_CHECKING:
    from tests.integration.downloads.fakeProvider import FakeProvider


@pytest.fixture
async def provider(
    monkeypatch: pytest.MonkeyPatch, object_store: FakeObjectStore
) -> "AsyncIterator[FakeProvider]":
    url = os.environ.get("ROCKIT_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Set ROCKIT_TEST_DATABASE_URL to a PostgreSQL admin URL")
    # Settings are read on import, after the test defaults are in place.
    from core.access.collectionAccess import shared_metadata
    from core.access.db import db_context
    from core.access.db.migrations import apply_migrations_async
    from core.framework import providers
    from core.framework.storage import Storage
    from tests.integration.downloads.fakeProvider import FakeProvider

    name = f"rockit_test_{uuid4().hex}"
    admin = create_async_engine(url, isolation_level="AUTOCOMMIT")
    async with admin.connect() as conn:
        await conn.execute(text(f'CREATE DATABASE "{name}"'))
    engine = create_async_engine(make_url(url).set(database=name), poolclass=NullPool)
    sessions = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    monkeypatch.setattr(db_context, "engine", engine)
    monkeypatch.setattr(db_context, "SessionLocal", sessions, raising=False)
    try:
        async with engine.begin() as conn:
            for schema in sorted({t.schema for t in shared_metadata.tables.values() if t.schema}):
                await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            await conn.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
            await conn.run_sync(shared_metadata.create_all)
        await apply_migrations_async(engine)
        async with sessions() as session:
            for table in shared_metadata.tables.values():
                if table.name.endswith("_enum"):
                    await session.execute(
                        insert(table), [dict(key=i, value=str(i)) for i in range(1, 9)]
                    )
            await session.execute(
                insert(shared_metadata.tables["core.provider"]),
                [dict(id=i, name=f"Source {i}", module=f"source{i}") for i in (1, 2)],
            )
            await session.execute(
                insert(shared_metadata.tables["core.storage_object"]),
                dict(id=1000, public_id="storage-test", bucket="test", key="test"),
            )
            await session.execute(
                insert(shared_metadata.tables["core.image"]),
                dict(id=1000, public_id="image", storage_object_id=1000, dominant_color="#000000"),
            )
            await session.execute(
                insert(shared_metadata.tables["core.language"]),
                dict(id=1, lang_code="en", language="English"),
            )
            await session.execute(
                insert(shared_metadata.tables["core.user"]),
                [
                    dict(id=i, public_id=f"user-{i}", username=f"user-{i}", image_id=1000)
                    for i in (1, 2)
                ],
            )
            await session.commit()
        monkeypatch.setattr(Storage, "ensure_bucket_async", AsyncMock())
        fake = FakeProvider()
        monkeypatch.setattr(providers, "find_provider", lambda provider_id: fake)  # pyright: ignore[reportUnknownLambdaType,reportUnknownArgumentType]
        monkeypatch.setattr(
            providers,
            "find_media_provider",
            lambda provider_id: fake,  # pyright: ignore[reportUnknownLambdaType,reportUnknownArgumentType]
        )
        yield fake
    finally:
        await engine.dispose()
        async with admin.connect() as conn:
            await conn.execute(text(f'DROP DATABASE "{name}" WITH (FORCE)'))
        await admin.dispose()
