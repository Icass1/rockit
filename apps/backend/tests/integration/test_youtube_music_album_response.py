"""Exercise album response relationships using a real async ORM session."""

from collections.abc import AsyncIterator
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import insert, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from core.access.db.ormModels.image import ImageRow
from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.storageObject import StorageObjectRow
from core.access.db.shared_metadata import shared_metadata
from core.enums.mediaTypeEnum import MediaTypeEnum
from result import Result
from youtubeMusic.access.coreMediaAccess import CoreMediaAccess
from youtubeMusic.access.db.ormModels.artist import ArtistRow
from youtubeMusic.access.youtubeMusicAccess import YoutubeMusicAccess
from youtubeMusic.framework.youtubeMusic import YoutubeMusic
from youtubeMusic.utils.youtubeMusicApi import YoutubeMusicAlbum, YoutubeMusicTrack


@pytest.fixture
async def album_session() -> AsyncIterator[AsyncSession]:
    engine = create_async_engine("sqlite+aiosqlite://")
    try:
        async with engine.begin() as connection:
            await connection.execute(text("ATTACH DATABASE ':memory:' AS core"))
            await connection.execute(text("ATTACH DATABASE ':memory:' AS youtube_music"))
            tables = [
                table
                for table in shared_metadata.tables.values()
                if table.schema == "youtube_music"
                or table in (CoreMediaRow.__table__, ImageRow.__table__, StorageObjectRow.__table__)
            ]
            await connection.run_sync(
                lambda sync_connection: shared_metadata.create_all(
                    bind=sync_connection, tables=tables
                )
            )
            await connection.execute(
                insert(StorageObjectRow).values(
                    id=1, public_id="artwork", bucket="rockit-test", key="cover.webp"
                )
            )
            await connection.execute(
                insert(ImageRow).values(
                    id=1, public_id="image", storage_object_id=1, dominant_color="#123456"
                )
            )
            async with AsyncSession(bind=connection, expire_on_commit=False) as session:
                yield session
    finally:
        await engine.dispose()


@pytest.mark.parametrize("with_artist", [False, True])
@pytest.mark.parametrize("track_count", [0, 2])
async def test_created_and_existing_albums_have_response_artwork(
    album_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    with_artist: bool,
    track_count: int,
) -> None:
    """New albums must be as safe to serialize as albums loaded by a later request."""
    monkeypatch.setattr(YoutubeMusic, "provider_name", "youtubeMusic", raising=False)
    artist_map: dict[str, ArtistRow] = {}
    if with_artist:
        core_artist = CoreMediaRow(
            provider_id=1, media_type_key=MediaTypeEnum.ARTIST.value, public_id="artist"
        )
        album_session.add(core_artist)
        await album_session.flush()
        artist = ArtistRow(id=core_artist.id, youtube_id="artist", name="Artist", image_id=1)
        album_session.add(artist)
        await album_session.flush()
        artist_map[artist.name] = artist

    raw = YoutubeMusicAlbum(
        youtube_id="album",
        title="Album",
        artists=list(artist_map),
        release_year=2026,
        thumbnail_url="https://example.com/cover.webp",
    )
    for existing in (False, True):
        if existing:
            album_session.expunge_all()
        created = await YoutubeMusicAccess.get_or_create_album_with_image_id_async(
            session=album_session, raw=raw, artist_map=artist_map, provider_id=1, image_id=1
        )
        assert created.is_ok(), created.info()
        album = created.result()
        # Inspect loaded state before any other query can incidentally load the artwork.
        assert "image" in album.__dict__
        assert "storage_object" in album.image.__dict__
        assert album.image.storage_object.key == "cover.webp"

        if not existing:
            for index in range(track_count):
                track = await YoutubeMusicAccess.get_or_create_track_with_image_id_async(
                    session=album_session,
                    raw=YoutubeMusicTrack(
                        youtube_id=f"track-{index}",
                        title=f"Song {index}",
                        artists=list(artist_map),
                        album=raw.title,
                        track_number=index + 1,
                    ),
                    artist_map=artist_map,
                    album_row=album,
                    provider_id=1,
                    image_id=1,
                )
                assert track.is_ok(), track.info()

        response = await YoutubeMusic._build_album_response(  # pyright: ignore[reportPrivateUsage]
            session=album_session, db_album=album, public_id=album.core_album.public_id
        )
        assert response.is_ok(), response.info()
        payload = response.result()
        assert payload.name == "Album"
        assert payload.dominantColor == "#123456"
        assert payload.imageUrl and "cover.webp" in payload.imageUrl
        assert [artist.name for artist in payload.artists] == list(artist_map)
        assert [song.name for song in payload.songs] == [
            f"Song {index}" for index in range(track_count)
        ]
        for song in payload.songs:
            assert song.imageUrl == payload.imageUrl
            assert [artist.name for artist in song.artists] == list(artist_map)


@pytest.fixture(autouse=True)
def core_update(monkeypatch: pytest.MonkeyPatch) -> AsyncMock:
    # These tests isolate credit batching or artwork loading. Core persistence
    # and the real write entry points are exercised against PostgreSQL separately.
    update = AsyncMock(return_value=Result[bool].ok(True))
    monkeypatch.setattr(CoreMediaAccess, "update_async", update)
    return update
