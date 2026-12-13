"""Repeatable authenticated ASGI/PostgreSQL browse benchmark, without injected latency.

Run from apps/backend with ENV_FILE pointing to hermetic test settings:
uv run python tests/performance/media_browse_benchmark.py --seed --albums 1000 \
    --output /tmp/media-before.json
Run again without --seed after applying the catalog migration to the same database.
Only databases named rockit_media_bench_* are accepted. No external provider or S3
requests are needed: every fixture has complete local metadata.
"""

import argparse
import asyncio
import json
import statistics
import time
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any
from uuid import NAMESPACE_URL, uuid5

import httpx
from fastapi import FastAPI
from sqlalchemy import event, insert, text
from sqlalchemy.engine import Connection, make_url
from sqlalchemy.engine.interfaces import ExecutionContext
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from config import settings
from constants import SESSION_COOKIE
from core.access.db import db_context
from core.access.db.database import ResilientAsyncSession
from core.access.db.migrations import apply_migrations_async
from core.access.db.shared_metadata import shared_metadata
from core.framework import providers
from core.framework.websocket import handlers as handlers  # Register message types.
from core.middlewares.dbSessionMiddleware import DBSessionMiddleware
from default.framework.provider.defaultProvider import DefaultProvider
from spotify.framework.provider.spotifyProvider import SpotifyProvider
from spotify.framework.spotify import Spotify


def public_id(label: str) -> str:
    return str(uuid5(NAMESPACE_URL, f"rockit-benchmark/{label}"))


async def seed(albums: int, tracks_per_album: int) -> None:
    """Seed ordinary albums, artist credits, listens, and one large playlist."""
    async with db_context.engine.begin() as conn:
        for schema in sorted({t.schema for t in shared_metadata.tables.values() if t.schema}):
            await conn.execute(text(f'CREATE SCHEMA IF NOT EXISTS "{schema}"'))
        await conn.execute(text("CREATE EXTENSION IF NOT EXISTS pg_trgm"))
        await conn.run_sync(shared_metadata.create_all)
    await apply_migrations_async(engine=db_context.engine)
    async with AsyncSession(db_context.engine) as session:

        async def add(table: str, rows: list[dict[str, Any]]) -> None:
            for offset in range(0, len(rows), 500):
                await session.execute(
                    insert(shared_metadata.tables[table]), rows[offset : offset + 500]
                )

        for enum in (
            "media_type_enum",
            "queue_type_enum",
            "repeat_mode_enum",
            "platform_enum",
            "playlist_contributor_role_enum",
        ):
            await add(f"core.{enum}", [dict(key=i, value=str(i)) for i in range(1, 7)])
        await add(
            "core.provider",
            [
                dict(id=1, name="Default", module="default"),
                dict(id=2, name="Spotify", module="spotify"),
            ],
        )
        await add(
            "core.storage_object",
            [dict(id=1, public_id=public_id("image-object"), bucket="benchmark", key="cover.webp")],
        )
        await add(
            "core.image",
            [
                dict(
                    id=1,
                    public_id=public_id("image"),
                    storage_object_id=1,
                    dominant_color="#123456",
                )
            ],
        )
        await add("core.language", [dict(id=1, lang_code="en", language="English")])
        await add(
            "core.user", [dict(id=1, public_id=public_id("user"), username="benchmark", image_id=1)]
        )
        now = datetime.now(UTC)
        await add(
            "core.session",
            [
                dict(
                    session_id=public_id("session"),
                    user_id=1,
                    platform_key=1,
                    expires_at=now + timedelta(days=1),
                )
            ],
        )
        artist_ids = list(range(1, 101))
        album_ids = list(range(101, 101 + albums))
        track_ids = list(range(101 + albums, 101 + albums + albums * tracks_per_album))
        playlist_id = track_ids[-1] + 1
        await add(
            "core.media",
            [
                dict(id=i, public_id=public_id(f"media-{i}"), provider_id=2, media_type_key=kind)
                for kind, ids in ((1, artist_ids), (2, album_ids), (4, track_ids))
                for i in ids
            ]
            + [
                dict(
                    id=playlist_id, public_id=public_id("playlist"), provider_id=1, media_type_key=3
                )
            ],
        )
        await add(
            "spotify.artist",
            [
                dict(
                    id=i,
                    spotify_id=f"artist{i}",
                    name=f"Artist {i}",
                    image_id=1,
                    followers=0,
                    popularity=0,
                )
                for i in artist_ids
            ],
        )
        await add(
            "spotify.album",
            [
                dict(
                    id=i,
                    spotify_id=f"album{i}",
                    name=f"Album {i}",
                    image_id=1,
                    release_date="2026-01-01",
                    popularity=0,
                    disc_count=1,
                )
                for i in album_ids
            ],
        )
        await add(
            "spotify.album_artist",
            [
                dict(album_id=i, artist_id=artist_ids[n % len(artist_ids)])
                for n, i in enumerate(album_ids)
            ],
        )
        await add(
            "spotify.track",
            [
                dict(
                    id=i,
                    spotify_id=f"track{i}",
                    name=f"Song {i}",
                    duration_ms=180000,
                    disc_number=1,
                    track_number=n % tracks_per_album + 1,
                    album_id=album_ids[n // tracks_per_album],
                    isrc=f"BENCH{i}",
                )
                for n, i in enumerate(track_ids)
            ],
        )
        await add(
            "spotify.track_artist",
            [
                dict(track_id=i, artist_id=artist_ids[(n // tracks_per_album) % len(artist_ids)])
                for n, i in enumerate(track_ids)
            ],
        )
        await add(
            "default_schema.playlist",
            [dict(id=playlist_id, name="Large benchmark playlist", image_id=1, owner_id=1)],
        )
        await add(
            "default_schema.playlist_contributor",
            [dict(playlist_id=playlist_id, user_id=1, role_key=1)],
        )
        await add(
            "default_schema.playlist_media",
            [
                dict(playlist_id=playlist_id, media_id=i, position=n)
                for n, i in enumerate(track_ids)
            ],
        )
        await add(
            "core.user_library_media",
            [
                dict(user_id=1, media_id=i)
                for i in album_ids + track_ids[::tracks_per_album] + [playlist_id]
            ],
        )
        await add(
            "core.user_media_listened",
            [
                dict(user_id=1, media_id=i, date_added=now - timedelta(minutes=n + 1))
                for n, i in enumerate(track_ids)
            ],
        )
        await add(
            "core.user_media_listen_interval",
            [
                dict(
                    user_id=1,
                    media_id=i,
                    date_added=now - timedelta(minutes=n + 1),
                    time_ms_start=0,
                    time_ms_end=120000,
                )
                for n, i in enumerate(track_ids)
            ],
        )
        await add(
            "core.user_media_clicked",
            [
                dict(user_id=1, media_id=i, date_added=now - timedelta(minutes=n + 1))
                for n, i in enumerate(album_ids[:6] + [playlist_id])
            ],
        )
        await session.commit()
    async with db_context.engine.begin() as conn:
        await conn.execute(text("ANALYZE"))


async def main() -> None:
    from core.controllers import (
        collectionController,
        mediaController,
        statsController,
        userController,
    )

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--seed", action="store_true")
    parser.add_argument("--albums", type=int, default=1000)
    parser.add_argument("--tracks-per-album", type=int, default=12)
    parser.add_argument("--samples", type=int, default=5)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    if not settings.DB_NAME.startswith("rockit_media_bench_"):
        parser.error("DB_NAME must start with rockit_media_bench_")
    if min(args.albums, args.tracks_per_album, args.samples) < 1:
        parser.error("Fixture sizes and samples must be positive")
    if args.seed:
        admin = create_async_engine(
            make_url(db_context.engine.url).set(database="postgres"), isolation_level="AUTOCOMMIT"
        )
        async with admin.connect() as conn:
            await conn.execute(text(f'CREATE DATABASE "{settings.DB_NAME}"'))
        await admin.dispose()
        await seed(albums=args.albums, tracks_per_album=args.tracks_per_album)
    else:
        async with db_context.engine.begin() as conn:
            await conn.run_sync(shared_metadata.create_all)
        await apply_migrations_async(engine=db_context.engine)
    db_context.SessionLocal = async_sessionmaker(
        db_context.engine, class_=ResilientAsyncSession, expire_on_commit=False
    )
    default, spotify = DefaultProvider(), SpotifyProvider()
    default.set_info(provider_id=1, provider_name="Default")
    spotify.set_info(provider_id=2, provider_name="Spotify")
    Spotify.provider_name = "Spotify"
    setattr(providers, "_providers", [default, spotify])
    app = FastAPI()
    app.add_middleware(DBSessionMiddleware)
    for router in (
        userController.router,
        statsController.router,
        mediaController.router,
        collectionController.router,
    ):
        app.include_router(router)
    queries: list[str] = []
    provider_calls: list[str] = []

    def count(
        _conn: Connection,
        _cursor: object,
        statement: str,
        _params: object,
        _context: ExecutionContext,
        _many: bool,
    ) -> None:
        queries.append(statement)

    event.listen(db_context.engine.sync_engine, "before_cursor_execute", count)
    for provider in providers.get_media_providers():
        for method_name in (
            "get_songs_async",
            "get_albums_async",
            "get_playlists_without_medias_async",
            "get_videos_async",
            "get_artists_async",
        ):
            original = getattr(provider, method_name)

            def wrap(
                original: Callable[..., Awaitable[object]] = original,
                label: str = f"{provider.get_name()}.{method_name}",
            ) -> Callable[..., Awaitable[object]]:
                async def call(*args: object, **kwargs: object) -> object:
                    provider_calls.append(label)
                    return await original(*args, **kwargs)

                return call

            setattr(provider, method_name, wrap())
    cases = [
        ("library", "/user/library/medias"),
        ("home", "/stats/home"),
        ("library_stats", "/stats/user"),
        ("library_page_data", "library_page_data"),
        (
            "playlist_first_page",
            f"/media/collection/{public_id('playlist')}/items?offset=0&limit=100",
        ),
    ]
    report: dict[str, Any] = dict(
        database=settings.DB_NAME,
        albums=args.albums,
        tracks_per_album=args.tracks_per_album,
        samples=args.samples,
        transport="authenticated httpx ASGI; real PostgreSQL; includes JSON serialization",
        results=[],
    )
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://benchmark",
        cookies={SESSION_COOKIE: public_id("session")},
    ) as client:
        for name, path in cases:
            timings: list[float] = []
            counts: list[int] = []
            calls: list[int] = []
            sizes: list[int] = []
            response: httpx.Response | None = None
            for attempt in range(args.samples + 1):
                queries.clear()
                provider_calls.clear()
                started = time.perf_counter()
                stats_body = dict(range="30d", start=None, end=None, timezoneOffsetMinutes=0)
                if path == "library_page_data":
                    library_response, stats_response = await asyncio.gather(
                        client.get("/user/library/medias", timeout=120),
                        client.post("/stats/user", json=stats_body, timeout=120),
                    )
                    assert stats_response.status_code == 200, stats_response.text[:1000]
                    response = library_response
                    response_bytes = len(library_response.content) + len(stats_response.content)
                elif path == "/stats/user":
                    response = await client.post(path, json=stats_body, timeout=120)
                    response_bytes = len(response.content)
                else:
                    response = await client.get(path, timeout=120)
                    response_bytes = len(response.content)
                elapsed = (time.perf_counter() - started) * 1000
                assert response.status_code == 200, (
                    path,
                    response.status_code,
                    response.text[:1000],
                )
                if attempt:
                    timings.append(round(elapsed, 2))
                    counts.append(len(queries))
                    calls.append(len(provider_calls))
                    sizes.append(response_bytes)
            row = dict(
                case=name,
                ms=timings,
                median_ms=round(statistics.median(timings), 2),
                max_ms=max(timings),
                sql_queries=counts,
                provider_calls=calls,
                bytes=sizes,
            )
            report["results"].append(row)
            print(json.dumps(row), flush=True)
            assert response is not None
            args.output.with_name(args.output.stem + f"-{name}-response.json").write_text(
                response.text
            )
    args.output.write_text(json.dumps(report, indent=2) + "\n")
    await db_context.close()


if __name__ == "__main__":
    asyncio.run(main())
