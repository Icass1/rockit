"""Albums and artists first known only by name must become the real one, never a copy."""

from collections.abc import AsyncIterator

import pytest
from sqlalchemy import Column, Table, func, insert, select, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine

from core.access.db.ormModels.image import ImageRow
from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.song import CoreSongRow
from core.access.db.ormModels.song_artist import CoreSongArtistRow
from core.access.db.ormModels.storageObject import StorageObjectRow
from core.access.db.ormModels.user_liked_media import UserLikedMediaRow
from core.access.db.shared_metadata import shared_metadata
from result import Result, ResultCode
from youtubeMusic.access.db.associationTables.track_album_artists import track_artists
from youtubeMusic.access.db.ormModels.album import AlbumRow
from youtubeMusic.access.db.ormModels.artist import ArtistRow
from youtubeMusic.access.db.ormModels.track import TrackRow
from youtubeMusic.access.youtubeMusicAccess import YoutubeMusicAccess
from youtubeMusic.framework.download.imageDownload import ImageDownload
from youtubeMusic.framework.youtubeMusic import YoutubeMusic
from youtubeMusic.utils.youtubeMusicApi import (
    YoutubeMusicAlbum,
    YoutubeMusicApi,
    YoutubeMusicArtist,
    YoutubeMusicTrack,
)

CORE_TABLES = {
    "core.media",
    "core.image",
    "core.storage_object",
    "core.artist",
    "core.album",
    "core.album_artist",
    "core.song",
    "core.song_artist",
    "core.user_liked_media",
}

ALBUM_ID = "MPREb_album"
ARTIST = "Artist"


def _track(youtube_id: str, number: int, album_youtube_id: str | None = None) -> YoutubeMusicTrack:
    return YoutubeMusicTrack(
        youtube_id=youtube_id,
        title=f"Song {youtube_id}",
        artists=[ARTIST],
        album="Album",
        album_youtube_id=album_youtube_id,
        duration_ms=1000,
        thumbnail_url="https://example.com/cover.webp",
        track_number=number,
    )


ALBUM_TRACKS = [_track(youtube_id=f"t{n}", number=n, album_youtube_id=ALBUM_ID) for n in (1, 2, 3)]


@pytest.fixture
async def session(monkeypatch: pytest.MonkeyPatch) -> AsyncIterator[AsyncSession]:
    engine = create_async_engine("sqlite+aiosqlite://")
    tables = [
        table
        for table in shared_metadata.tables.values()
        if table.schema == "youtube_music" or table.fullname in CORE_TABLES
    ]
    created = {table.fullname for table in tables}
    references = YoutubeMusicAccess._reference_columns  # pyright: ignore[reportPrivateUsage]

    def created_references(
        targets: frozenset[str], skipped: frozenset[str] = frozenset()
    ) -> list[tuple[Table, Column[int]]]:
        return [
            (table, column)
            for table, column in references(targets=targets, skipped=skipped)
            if table.fullname in created
        ]

    monkeypatch.setattr(YoutubeMusicAccess, "_reference_columns", created_references)
    monkeypatch.setattr(YoutubeMusic, "provider_name", "youtubeMusic", raising=False)

    async def provider_id() -> Result[int]:
        return Result(code=ResultCode.OK, message="OK", result=1)

    async def image(session: AsyncSession, url: str) -> Result[ImageRow]:
        row = await session.get(ImageRow, 1)
        assert row is not None
        return Result(code=ResultCode.OK, message="OK", result=row)

    async def album_info(youtube_id: str) -> Result[YoutubeMusicAlbum]:
        album = YoutubeMusicAlbum(
            youtube_id=youtube_id,
            title="Album",
            artists=[ARTIST],
            release_year=2026,
            thumbnail_url="https://example.com/cover.webp",
        )
        return Result(code=ResultCode.OK, message="OK", result=album)

    async def album_tracks(youtube_id: str) -> Result[list[YoutubeMusicTrack]]:
        return Result(code=ResultCode.OK, message="OK", result=ALBUM_TRACKS)

    async def track_info(youtube_id: str) -> Result[YoutubeMusicTrack]:
        # The track page does not say which album the track is on.
        number = int(youtube_id[1:])
        return Result(code=ResultCode.OK, message="OK", result=_track(youtube_id, number))

    monkeypatch.setattr(YoutubeMusic, "get_provider_id", provider_id)
    monkeypatch.setattr(ImageDownload, "download_and_create_internal_image_async", image)
    monkeypatch.setattr(YoutubeMusicApi, "get_album_info_async", album_info)
    monkeypatch.setattr(YoutubeMusicApi, "get_album_tracks_async", album_tracks)
    monkeypatch.setattr(YoutubeMusicApi, "get_track_info_async", track_info)

    async def artist_info(youtube_id: str) -> Result[YoutubeMusicArtist]:
        artist = YoutubeMusicArtist(
            youtube_id=youtube_id, name=ARTIST, thumbnail_url="https://example.com/a.webp"
        )
        return Result(code=ResultCode.OK, message="OK", result=artist)

    async def top_songs(youtube_id: str) -> Result[list[YoutubeMusicTrack]]:
        return Result(code=ResultCode.OK, message="OK", result=[])

    monkeypatch.setattr(YoutubeMusicApi, "get_artist_info_async", artist_info)
    monkeypatch.setattr(YoutubeMusicApi, "get_artist_top_songs_async", top_songs)

    try:
        async with engine.begin() as connection:
            await connection.execute(text("ATTACH DATABASE ':memory:' AS core"))
            await connection.execute(text("ATTACH DATABASE ':memory:' AS youtube_music"))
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
                insert(ImageRow).values(id=1, public_id="image", storage_object_id=1)
            )
            async with AsyncSession(bind=connection, expire_on_commit=False) as db_session:
                yield db_session
    finally:
        await engine.dispose()


async def _albums(session: AsyncSession) -> list[AlbumRow]:
    result = await session.execute(select(AlbumRow).order_by(AlbumRow.id))
    return list(result.scalars().all())


async def _track_rows(session: AsyncSession) -> dict[str, TrackRow]:
    result = await session.execute(select(TrackRow).execution_options(populate_existing=True))
    return {track.youtube_id: track for track in result.scalars().all()}


async def test_tracks_without_album_id_share_one_album_without_made_up_id(
    session: AsyncSession,
) -> None:
    for youtube_id in ("t1", "t2"):
        added = await YoutubeMusic.add_track_async(session=session, youtube_id=youtube_id)
        assert added.is_ok(), added.info()

    albums = await _albums(session=session)
    assert [album.youtube_id for album in albums] == [None]
    core_media = await session.get(CoreMediaRow, albums[0].id)
    assert core_media is not None and core_media.provider_url == ""


async def test_adding_album_gives_name_only_album_its_id(session: AsyncSession) -> None:
    added = await YoutubeMusic.add_track_async(session=session, youtube_id="t2")
    assert added.is_ok(), added.info()
    album_public_id = added.result().album.publicId

    response = await YoutubeMusic.add_album_async(session=session, youtube_id=ALBUM_ID)
    assert response.is_ok(), response.info()

    albums = await _albums(session=session)
    assert [album.youtube_id for album in albums] == [ALBUM_ID]
    # Likes, library entries and links to the album keep working.
    assert response.result().publicId == album_public_id
    assert [song.name for song in response.result().songs] == ["Song t1", "Song t2", "Song t3"]

    tracks = await _track_rows(session=session)
    assert {track.album_id for track in tracks.values()} == {albums[0].id}
    assert tracks["t2"].track_number == 2
    core_song = await session.get(CoreSongRow, tracks["t2"].id, populate_existing=True)
    assert core_song is not None and core_song.track_number == 2


async def test_duplicate_name_only_albums_are_merged_with_their_references(
    session: AsyncSession,
) -> None:
    first = await YoutubeMusic.add_track_async(session=session, youtube_id="t1")
    assert first.is_ok(), first.info()
    # Simulate data stored before this fix: two rows for the same name-only album.
    second_raw = YoutubeMusicAlbum(
        youtube_id=None, title="Elsewhere", artists=[], release_year=None, thumbnail_url=""
    )
    second_album = await YoutubeMusicAccess.get_or_create_album_with_image_id_async(
        session=session, raw=second_raw, artist_map={}, provider_id=1, image_id=1
    )
    assert second_album.is_ok(), second_album.info()
    stray = await YoutubeMusicAccess.get_or_create_track_with_image_id_async(
        session=session,
        raw=_track(youtube_id="t3", number=1),
        artist_map={},
        album_row=second_album.result(),
        provider_id=1,
        image_id=1,
    )
    assert stray.is_ok(), stray.info()
    removed_id = second_album.result().id
    kept_id = (await _albums(session=session))[0].id
    # User 7 liked both copies, user 8 only the one that goes away.
    session.add_all(
        [
            UserLikedMediaRow(user_id=7, media_id=kept_id),
            UserLikedMediaRow(user_id=7, media_id=removed_id),
            UserLikedMediaRow(user_id=8, media_id=removed_id),
        ]
    )
    await session.flush()

    response = await YoutubeMusic.add_album_async(session=session, youtube_id=ALBUM_ID)
    assert response.is_ok(), response.info()

    albums = await _albums(session=session)
    assert [album.youtube_id for album in albums] == [ALBUM_ID]
    assert await session.get(CoreMediaRow, removed_id) is None
    assert albums[0].id == kept_id
    likes = await session.execute(
        select(UserLikedMediaRow.user_id, UserLikedMediaRow.media_id).order_by(
            UserLikedMediaRow.user_id
        )
    )
    assert [tuple(row) for row in likes.all()] == [(7, kept_id), (8, kept_id)]
    assert (await _track_rows(session=session))["t3"].track_number == 3


async def test_merge_command_moves_tracks_from_old_duplicate(session: AsyncSession) -> None:
    # Data stored before this fix: the real album first, then the stray track's own album.
    real = await YoutubeMusic.add_album_async(session=session, youtube_id=ALBUM_ID)
    assert real.is_ok(), real.info()
    # Stored with the old made-up id, which the migration then cleared.
    stray_album = await YoutubeMusicAccess.get_or_create_album_with_image_id_async(
        session=session,
        raw=YoutubeMusicAlbum(
            youtube_id="album-Album", title="Album", artists=[], release_year=None, thumbnail_url=""
        ),
        artist_map={},
        provider_id=1,
        image_id=1,
    )
    assert stray_album.is_ok(), stray_album.info()
    stray_album.result().youtube_id = None
    stray_album_id = stray_album.result().id
    track = (await _track_rows(session=session))["t3"]
    track.album = stray_album.result()
    track.track_number = 1
    await session.flush()

    to_merge = await YoutubeMusic.get_albums_to_merge_async(session=session)
    assert to_merge.is_ok() and to_merge.result() == [ALBUM_ID]

    merged = await YoutubeMusic.merge_duplicate_album_async(session=session, youtube_id=ALBUM_ID)
    assert merged.is_ok(), merged.info()
    assert (merged.result().tracks_moved, merged.result().albums_removed) == (1, 1)
    assert [album.youtube_id for album in await _albums(session=session)] == [ALBUM_ID]
    assert await session.get(CoreMediaRow, stray_album_id) is None
    assert (await _track_rows(session=session))["t3"].track_number == 3


async def test_track_in_another_real_album_stays_there(session: AsyncSession) -> None:
    single = await YoutubeMusicAccess.get_or_create_album_with_image_id_async(
        session=session,
        raw=YoutubeMusicAlbum(
            youtube_id="MPREb_single",
            title="Single",
            artists=[],
            release_year=None,
            thumbnail_url="",
        ),
        artist_map={},
        provider_id=1,
        image_id=1,
    )
    assert single.is_ok(), single.info()
    in_single = await YoutubeMusicAccess.get_or_create_track_with_image_id_async(
        session=session,
        raw=_track(youtube_id="t1", number=1),
        artist_map={},
        album_row=single.result(),
        provider_id=1,
        image_id=1,
    )
    assert in_single.is_ok(), in_single.info()

    response = await YoutubeMusic.add_album_async(session=session, youtube_id=ALBUM_ID)
    assert response.is_ok(), response.info()

    tracks = await _track_rows(session=session)
    assert tracks["t1"].album_id == single.result().id
    album_count = await session.scalar(select(func.count()).select_from(AlbumRow))
    assert album_count == 2


ARTIST_ID = "UC_artist"


async def _artists(session: AsyncSession) -> list[ArtistRow]:
    result = await session.execute(select(ArtistRow).order_by(ArtistRow.id))
    return list(result.scalars().all())


async def _real_artist(session: AsyncSession, youtube_id: str) -> ArtistRow:
    created = await YoutubeMusicAccess.get_or_create_artist_with_image_id_async(
        session=session,
        raw=YoutubeMusicArtist(youtube_id=youtube_id, name=ARTIST, thumbnail_url=""),
        provider_id=1,
        image_id=1,
    )
    assert created.is_ok(), created.info()
    return created.result()


async def test_track_credits_share_one_artist_without_made_up_id(session: AsyncSession) -> None:
    for youtube_id in ("t1", "t2"):
        added = await YoutubeMusic.add_track_async(session=session, youtube_id=youtube_id)
        assert added.is_ok(), added.info()

    artists = await _artists(session=session)
    assert [(artist.name, artist.youtube_id) for artist in artists] == [(ARTIST, None)]
    core_media = await session.get(CoreMediaRow, artists[0].id)
    assert core_media is not None and core_media.provider_url == ""


async def test_adding_artist_gives_name_only_artist_its_id(session: AsyncSession) -> None:
    added = await YoutubeMusic.add_track_async(session=session, youtube_id="t1")
    assert added.is_ok(), added.info()
    artist_public_id = added.result().artists[0].publicId

    response = await YoutubeMusic.add_artist_async(session=session, youtube_id=ARTIST_ID)
    assert response.is_ok(), response.info()

    artists = await _artists(session=session)
    assert [artist.youtube_id for artist in artists] == [ARTIST_ID]
    assert response.result().publicId == artist_public_id
    core_media = await session.get(CoreMediaRow, artists[0].id)
    assert core_media is not None
    assert core_media.provider_url == f"https://music.youtube.com/channel/{ARTIST_ID}"

    # Tracks added later credit the real artist rather than a new name-only one.
    later = await YoutubeMusic.add_track_async(session=session, youtube_id="t2")
    assert later.is_ok(), later.info()
    assert len(await _artists(session=session)) == 1


async def test_merge_moves_credits_and_references_to_real_artist(session: AsyncSession) -> None:
    # Data stored before this fix: the track credits a name-only artist and the
    # real artist was added separately.
    added = await YoutubeMusic.add_track_async(session=session, youtube_id="t1")
    assert added.is_ok(), added.info()
    unknown = (await _artists(session=session))[0]
    unknown_id = unknown.id
    real = await _real_artist(session=session, youtube_id=ARTIST_ID)
    session.add(UserLikedMediaRow(user_id=7, media_id=unknown_id))
    await session.flush()

    merged = await YoutubeMusic.merge_duplicate_artists_async(session=session)
    assert merged.is_ok() and merged.result() == 1, merged.info()

    assert [artist.youtube_id for artist in await _artists(session=session)] == [ARTIST_ID]
    assert await session.get(CoreMediaRow, unknown_id) is None
    credits = await session.execute(select(track_artists.c.artist_id))
    assert credits.scalars().all() == [real.id]
    core_credits = await session.execute(select(CoreSongArtistRow.artist_id))
    assert core_credits.scalars().all() == [real.id]
    likes = await session.execute(select(UserLikedMediaRow.media_id))
    assert likes.scalars().all() == [real.id]


async def test_merge_skips_names_shared_by_several_real_artists(session: AsyncSession) -> None:
    added = await YoutubeMusic.add_track_async(session=session, youtube_id="t1")
    assert added.is_ok(), added.info()
    await _real_artist(session=session, youtube_id="UC_one")
    await _real_artist(session=session, youtube_id="UC_two")

    merged = await YoutubeMusic.merge_duplicate_artists_async(session=session)
    assert merged.is_ok() and merged.result() == 0, merged.info()
    assert len(await _artists(session=session)) == 3
