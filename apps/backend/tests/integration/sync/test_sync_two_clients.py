"""Two real client ``SyncClient``s against a running ``/sync/v1``.

The test serves the sync router on the disposable database and runs
``tests/frontend/sync/twoClients.ts`` in Node, which connects two clients of
the same user and checks that their changes reach each other, also across a
reconnect, and that each mutation's optimistic rows equal what the change log
delivers. It needs Node and the workspace's ``node_modules``; without them it
skips.
"""

import asyncio
import shutil
from pathlib import Path
from types import SimpleNamespace

import pytest
import uvicorn
from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.syncFixtureAccess import SyncFixtureShape
from core.controllers import syncController
from core.framework.media.image import Image
from core.framework.sync.syncFixture import SyncFixture
from core.framework.sync.syncHub import sync_hub
from result import Result

USER_ID = 1
VIEWER = "user-1"
FRIEND = "user-2"
ROOT = Path(__file__).resolve().parents[5]
SCRIPT = ROOT / "tests/frontend/sync/twoClients.ts"
TSX = ROOT / "node_modules/tsx/dist/cli.mjs"
SCRIPT_TIMEOUT_SECONDS = 90.0

SHAPE = SyncFixtureShape(
    artists=2,
    albums=2,
    songs=6,
    playlists=1,
    large_playlists=0,
    large_playlist_entries=0,
    playlist_entries=0,
)


async def _user_from_query(websocket: WebSocket) -> int:
    """Stands in for the session cookie: the test names the user in the URL."""
    user = websocket.query_params.get("user")
    if user is None:
        raise WebSocketDisconnect(code=4001, reason="Not logged in")
    return int(user)


async def _public_ids(session: AsyncSession, kind: str) -> list[str]:
    rows = await session.execute(
        text(
            "SELECT m.public_id FROM core.media m "
            "JOIN core.user_library_media l ON l.media_id = m.id AND l.user_id = :user "
            "WHERE split_part(m.provider_url, ':', 3) = :kind ORDER BY m.id"
        ),
        {"user": USER_ID, "kind": kind},
    )
    return list(rows.scalars())


@pytest.mark.parametrize("scenario", ["live", "offline", "optimistic"])
async def test_two_clients(
    synced: AsyncSession, monkeypatch: pytest.MonkeyPatch, scenario: str
) -> None:
    node = shutil.which("node")
    if node is None or not TSX.exists():
        pytest.skip("Needs Node and the workspace's node_modules")
    seeded = await SyncFixture.seed_async(session=synced, user_id=USER_ID, shape=SHAPE)
    assert seeded.is_ok(), seeded.info()
    await synced.commit()
    [playlist] = await _public_ids(synced, kind="playlist")
    songs = await _public_ids(synced, kind="song")

    monkeypatch.setattr(syncController, "get_user_id_from_websocket", _user_from_query)

    async def placeholder(session: AsyncSession, filename: str) -> Result[SimpleNamespace]:
        return Result[SimpleNamespace].ok(SimpleNamespace(id=1))

    # playlist.create uploads a placeholder image to object storage, which tests do not run.
    monkeypatch.setattr(Image, "ensure_default_image_async", placeholder)
    app = FastAPI()
    app.include_router(syncController.router)
    server = uvicorn.Server(
        uvicorn.Config(app, host="127.0.0.1", port=0, log_level="warning", lifespan="off")
    )
    await sync_hub.start_async()
    serving = asyncio.create_task(server.serve())
    try:
        while not server.started:
            assert not serving.done(), "the server stopped before it started"
            await asyncio.sleep(0.01)
        port = server.servers[0].sockets[0].getsockname()[1]
        process = await asyncio.create_subprocess_exec(
            node,
            str(TSX),
            "--tsconfig",
            str(ROOT / "tests/frontend/tsconfig.json"),
            str(SCRIPT),
            scenario,
            f"ws://127.0.0.1:{port}/sync/v1?user={USER_ID}",
            VIEWER,
            FRIEND,
            playlist,
            ",".join(songs[:2]),
            cwd=ROOT,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        try:
            stdout, stderr = await asyncio.wait_for(
                process.communicate(), timeout=SCRIPT_TIMEOUT_SECONDS
            )
        except TimeoutError:
            process.kill()
            raise
        assert process.returncode == 0, stderr.decode() or stdout.decode()
        assert f"{scenario} passed" in stdout.decode()
    finally:
        server.should_exit = True
        await serving
        await sync_hub.stop_async()
