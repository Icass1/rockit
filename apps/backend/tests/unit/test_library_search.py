"""Run the actual recursive access query against an isolated SQL fixture graph."""

import unicodedata
from collections.abc import Iterator
from datetime import datetime
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Integer,
    MetaData,
    String,
    Table,
    create_engine,
    exists,
    literal,
    select,
    union_all,
)
from sqlalchemy.engine import Connection, CursorResult
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql import Executable
from sqlalchemy.sql.selectable import CompoundSelect, Subquery

import core.access.collectionAccess as collection_access
import core.access.librarySearchAccess as library_access
from core.access.librarySearchAccess import LibrarySearchAccess
from core.enums.mediaTypeEnum import MediaTypeEnum
from core.framework.user.librarySearch import LIBRARY_MEDIA_TYPES, LibrarySearch
from result import Result, ResultCode

pytestmark = pytest.mark.unit
Graph = tuple[AsyncMock, Connection, Table]


@pytest.fixture
def graph(monkeypatch: pytest.MonkeyPatch) -> Iterator[Graph]:
    """Include duplicate paths, cycles, private collections, and disabled memberships."""
    metadata = MetaData()
    media = Table(
        "media",
        metadata,
        Column("id", Integer, primary_key=True),
        Column("public_id", String),
        Column("provider_id", Integer),
        Column("media_type_key", Integer),
        Column("date_added", DateTime),
        schema="core",
    )
    library = Table(
        "user_library_media",
        metadata,
        Column("user_id", Integer),
        Column("media_id", Integer),
        schema="core",
    )
    albums = Table(
        "album", metadata, Column("id", Integer), Column("name", String), schema="fixture"
    )
    songs = Table(
        "song",
        metadata,
        Column("id", Integer),
        Column("album_id", Integer),
        Column("name", String),
        Column("artist", String),
        Column("date_added", DateTime),
        schema="fixture",
    )
    playlists = Table(
        "playlist",
        metadata,
        Column("id", Integer),
        Column("name", String),
        Column("owner_id", Integer),
        Column("is_public", Boolean),
        schema="core",
    )
    membership = Table(
        "playlist_media",
        metadata,
        Column("id", Integer),
        Column("playlist_id", Integer),
        Column("media_id", Integer),
        Column("position", Integer),
        Column("disabled", Boolean),
        Column("added_at", DateTime),
        schema="core",
    )
    contributors = Table(
        "playlist_contributor",
        metadata,
        Column("playlist_id", Integer),
        Column("user_id", Integer),
        schema="core",
    )
    disabled = Table(
        "playlist_media_disabled",
        metadata,
        Column("playlist_media_id", Integer),
        Column("user_id", Integer),
        schema="core",
    )
    monkeypatch.setattr(collection_access, "shared_metadata", metadata)
    monkeypatch.setattr(library_access, "shared_metadata", metadata)

    def fixture_search_index() -> str:
        return """
        SELECT id AS internal_id, name, artist AS subtitle, 4 AS media_type_key,
               '' AS public_id, '' AS provider_name, NULL AS image_id FROM fixture.song
    """

    monkeypatch.setattr(library_access, "search_index_query", fixture_search_index)
    monkeypatch.setattr(collection_access, "search_index_query", fixture_search_index)

    def metadata_statement() -> CompoundSelect[Any]:
        return union_all(
            *[
                select(t.c.id, t.c.name, literal(None).label("image_id"))
                for t in (albums, songs, playlists)
            ]
        )

    def edge_statement(user_id: int) -> CompoundSelect[Any]:
        album_edges = select(
            songs.c.album_id.label("parent_id"),
            songs.c.id.label("media_id"),
            songs.c.id.label("position"),
            songs.c.date_added.label("added_at"),
        ).where(songs.c.album_id.is_not(None))
        playlist_edges = select(
            membership.c.playlist_id.label("parent_id"),
            membership.c.media_id,
            membership.c.position,
            membership.c.added_at.label("added_at"),
        ).where(membership.c.disabled.is_(False))
        playlist_edges = playlist_edges.where(
            ~exists(
                select(disabled.c.playlist_media_id).where(
                    disabled.c.user_id == user_id,
                    disabled.c.playlist_media_id == membership.c.id,
                )
            )
        )
        return union_all(album_edges, playlist_edges)

    def catalog_edges(user_id: int) -> Subquery:
        return edge_statement(user_id).subquery("collection_edges")

    catalog = SimpleNamespace(
        metadata=lambda: metadata_statement().subquery("collection_metadata"),
        edges=catalog_edges,
    )
    monkeypatch.setattr(collection_access, "collection_catalog", catalog)
    engine = create_engine("sqlite://")
    with engine.connect() as connection:
        for schema in ("core", "fixture"):
            connection.exec_driver_sql(f"ATTACH DATABASE ':memory:' AS {schema}")
        raw = connection.connection.driver_connection
        assert raw is not None

        def translate(value: str, source: str, target: str) -> str:
            return value.translate(str.maketrans(source, target))

        def lower(value: str | None) -> str | None:
            return value.lower() if value else value

        def concat(separator: str, *values: str | None) -> str:
            return separator.join(v for v in values if v is not None)

        raw.create_function("translate", 3, translate)
        raw.create_function("lower", 1, lower)

        def normalize(value: str) -> str:
            return unicodedata.normalize("NFC", value)

        raw.create_function("normalize", 1, normalize)
        raw.create_function("concat_ws", -1, concat)
        metadata.create_all(connection)
        now = datetime(2026, 1, 1)
        types = {
            1: 2,
            2: 3,
            3: 4,
            4: 4,
            5: 4,
            6: 3,
            7: 3,
            8: 4,
            9: 2,
            10: 4,
            11: 2,
            12: 4,
            13: 4,
            14: 4,
        }
        connection.execute(
            media.insert(),
            [
                dict(
                    id=id,
                    public_id=f"song-{id}" if kind == 4 else f"collection-{id}",
                    provider_id=1,
                    media_type_key=kind,
                    date_added=now,
                )
                for id, kind in types.items()
            ],
        )
        connection.execute(albums.insert(), [dict(id=id, name="Album") for id in (1, 9, 11)])
        connection.execute(
            songs.insert(),
            [
                dict(
                    id=3,
                    album_id=1,
                    name="The Contract",
                    artist="twenty one pilots",
                    date_added=now,
                ),
                dict(
                    id=4,
                    album_id=1,
                    name="E\u0301te\u0301 d’amour",
                    artist="Beyoncé",
                    date_added=now,
                ),
                *[
                    dict(
                        id=id,
                        album_id=9 if id == 10 else 11 if id == 12 else None,
                        name=f"Song {id}",
                        artist="Artist",
                        date_added=now,
                    )
                    for id in (5, 8, 10, 12, 13, 14)
                ],
            ],
        )
        connection.execute(
            playlists.insert(),
            [
                dict(id=id, name="Playlist", owner_id=1 if id == 2 else 2, is_public=id == 7)
                for id in (2, 6, 7)
            ],
        )
        connection.execute(
            library.insert(),
            [dict(user_id=1, media_id=id) for id in (1, 2, 3, 6)] + [dict(user_id=2, media_id=11)],
        )
        edges = [(2, 3), (2, 6), (6, 5), (2, 7), (7, 2), (7, 8), (2, 9), (2, 13), (2, 14)]
        connection.execute(
            membership.insert(),
            [
                dict(
                    id=i,
                    playlist_id=parent,
                    media_id=child,
                    position=i,
                    disabled=child == 14,
                    date_added=now,
                )
                for i, (parent, child) in enumerate(edges, 1)
            ],
        )
        connection.execute(disabled.insert(), dict(playlist_media_id=8, user_id=1))
        session = AsyncMock(spec=AsyncSession)

        async def execute(statement: Executable) -> CursorResult[Any]:
            return connection.execute(statement)

        session.execute.side_effect = execute
        yield session, connection, contributors
    engine.dispose()


async def test_album_playlist_and_direct_song_are_deduplicated_before_pagination(
    graph: Graph,
) -> None:
    session, _, _ = graph
    response = await LibrarySearchAccess.medias_async(
        session=session,
        user_id=1,
        media_types=[MediaTypeEnum.SONG],
        query="the contract",
        offset=0,
        limit=1,
    )
    assert response.is_ok(), response.info()
    records, total = response.result()
    assert total == 1
    assert [record.public_id for record in records] == ["song-3"]
    assert session.execute.await_count == 2


async def test_nested_collections_cycles_private_roots_and_disabled_edges(graph: Graph) -> None:
    session, _, _ = graph
    first = await LibrarySearchAccess.medias_async(
        session=session,
        user_id=1,
        media_types=[MediaTypeEnum.SONG],
        query="song",
        offset=0,
        limit=1,
    )
    second = await LibrarySearchAccess.medias_async(
        session=session,
        user_id=1,
        media_types=[MediaTypeEnum.SONG],
        query="song",
        offset=1,
        limit=1,
    )
    assert first.is_ok(), first.info()
    assert second.is_ok(), second.info()
    assert first.result()[1] == second.result()[1] == 2
    assert {first.result()[0][0].public_id, second.result()[0][0].public_id} == {
        "song-8",
        "song-10",
    }


async def test_granted_and_revoked_private_playlist_access_is_applied_at_each_search(
    graph: Graph,
) -> None:
    session, connection, contributors = graph
    connection.execute(contributors.insert(), dict(playlist_id=6, user_id=1))
    found = await LibrarySearchAccess.medias_async(
        session=session,
        user_id=1,
        media_types=[MediaTypeEnum.SONG],
        query="song 5",
        offset=0,
        limit=50,
    )
    assert found.is_ok(), found.info()
    assert [record.public_id for record in found.result()[0]] == ["song-5"]
    connection.execute(contributors.delete())
    revoked = await LibrarySearchAccess.medias_async(
        session=session,
        user_id=1,
        media_types=[MediaTypeEnum.SONG],
        query="song 5",
        offset=0,
        limit=50,
    )
    assert revoked.is_ok() and revoked.result()[1] == 0


@pytest.mark.parametrize(
    "query", ["ete d'amour", "ÉTÉ D’AMOUR", "beyonce", "contract twenty", "   ", "%", "_"]
)
async def test_unicode_artist_tokens_and_literal_wildcards(graph: Graph, query: str) -> None:
    session, _, _ = graph
    found = await LibrarySearchAccess.medias_async(
        session=session,
        user_id=1,
        media_types=[MediaTypeEnum.SONG],
        query=query,
        offset=0,
        limit=50,
    )
    assert found.is_ok(), found.info()
    expected = 0 if query in ("   ", "%", "_") else 1
    assert found.result()[1] == expected


async def test_other_users_library_is_not_searched(graph: Graph) -> None:
    session, _, _ = graph
    found = await LibrarySearchAccess.medias_async(
        session=session,
        user_id=2,
        media_types=[MediaTypeEnum.SONG],
        query="song",
        offset=0,
        limit=50,
    )
    assert found.is_ok(), found.info()
    assert [record.public_id for record in found.result()[0]] == ["song-12"]


async def test_every_media_type_is_found_and_types_narrow_the_search(graph: Graph) -> None:
    session, _, _ = graph
    found = await LibrarySearchAccess.medias_async(
        session=session, user_id=1, media_types=LIBRARY_MEDIA_TYPES, query="l", offset=0, limit=50
    )
    assert found.is_ok(), found.info()
    records, total = found.result()
    assert total == len(records)
    # Albums inside a playlist and playlists inside it, but not another user's private one.
    assert {record.public_id for record in records} >= {
        "collection-1",
        "collection-2",
        "collection-7",
        "collection-9",
    }
    assert "collection-6" not in {record.public_id for record in records}
    albums = await LibrarySearchAccess.medias_async(
        session=session,
        user_id=1,
        media_types=[MediaTypeEnum.ALBUM],
        query="album",
        offset=0,
        limit=50,
    )
    assert {record.public_id for record in albums.result()[0]} == {"collection-1", "collection-9"}


async def test_mixed_page_is_hydrated_by_type_in_page_order(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from core.access.collectionAccess import CollectionAccess
    from core.access.contentRatingAccess import ContentRatingAccess
    from core.framework.media.collection import Collection
    from core.framework.media.coreMedia import CoreMedia
    from core.framework.models.collection import CollectionRecord
    from core.responses.baseStationResponse import BaseStationResponse
    from core.responses.baseVideoResponse import BaseVideoResponse

    def record(id: int, public_id: str, kind: MediaTypeEnum) -> CollectionRecord:
        return CollectionRecord(
            id=id, public_id=public_id, provider_id=1, media_type_key=kind.value, name=public_id
        )

    def ok(value: object) -> AsyncMock:
        return AsyncMock(return_value=Result(code=ResultCode.OK, message="OK", result=value))

    video = BaseVideoResponse(
        provider="fixture",
        publicId="video",
        providerUrl="",
        name="video",
        imageUrl="",
        dominantColor="",
        duration_ms=None,
        artists=[],
        downloaded=False,
    )
    station = BaseStationResponse(
        provider="fixture", publicId="station", providerUrl="", name="station", imageUrl=""
    )
    playlist = record(2, "playlist", MediaTypeEnum.PLAYLIST)
    album = record(4, "album", MediaTypeEnum.ALBUM)
    page = [
        record(1, "video", MediaTypeEnum.VIDEO),
        playlist,
        record(3, "station", MediaTypeEnum.RADIO),
        album,
    ]
    access = ok((page, 4))
    songs = ok([])
    monkeypatch.setattr(LibrarySearchAccess, "medias_async", access)
    monkeypatch.setattr(CollectionAccess, "records_async", ok([album, playlist]))
    monkeypatch.setattr(
        Collection,
        "summaries_async",
        AsyncMock(
            side_effect=lambda session, records: [  # pyright: ignore
                Collection._summary(record=item, image_urls={})  # pyright: ignore
                for item in records  # pyright: ignore
            ]
        ),
    )
    monkeypatch.setattr(CoreMedia, "get_songs_async", songs)
    monkeypatch.setattr(CoreMedia, "get_videos_async", ok([video]))
    monkeypatch.setattr(CoreMedia, "get_stations_async", ok([station]))
    monkeypatch.setattr(ContentRatingAccess, "get_batch_async", ok({}))

    found = await LibrarySearch.medias_async(
        session=AsyncMock(spec=AsyncSession), user_id=1, query="a"
    )
    assert found.is_ok(), found.info()
    assert [(media.type, media.publicId) for media in found.result().medias] == [
        ("video", "video"),
        ("playlist", "playlist"),
        ("station", "station"),
        ("album", "album"),
    ]
    songs.assert_not_awaited()
    assert access.await_args is not None
    assert access.await_args.kwargs["media_types"] == LIBRARY_MEDIA_TYPES


async def test_shared_media_of_any_type_is_listed_once_newest_first(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from core.access.contentRatingAccess import ContentRatingAccess
    from core.framework.friend.sharing import Sharing
    from core.framework.media.coreMedia import CoreMedia
    from core.responses.baseArtistResponse import BaseArtistResponse
    from core.responses.baseStationResponse import BaseStationResponse

    def ok(value: object) -> AsyncMock:
        return AsyncMock(return_value=Result(code=ResultCode.OK, message="OK", result=value))

    def share(public_id: str, kind: MediaTypeEnum) -> SimpleNamespace:
        return SimpleNamespace(
            media=SimpleNamespace(public_id=public_id, media_type_key=kind.value)
        )

    station = BaseStationResponse(
        provider="fixture", publicId="station", providerUrl="", name="station", imageUrl=""
    )
    artist = BaseArtistResponse(
        provider="fixture",
        publicId="artist",
        url="",
        providerUrl="",
        name="artist",
        imageUrl="",
        dominantColor="",
    )
    shares = [
        share("station", MediaTypeEnum.RADIO),
        share("artist", MediaTypeEnum.ARTIST),
        share("station", MediaTypeEnum.RADIO),
        share("deleted", MediaTypeEnum.SONG),
    ]
    stations = ok([station])
    monkeypatch.setattr(Sharing, "get_inbox_async", ok(shares))
    monkeypatch.setattr(CoreMedia, "get_stations_async", stations)
    monkeypatch.setattr(CoreMedia, "get_artists_async", ok([artist]))
    monkeypatch.setattr(CoreMedia, "get_songs_async", ok([]))
    monkeypatch.setattr(ContentRatingAccess, "get_batch_async", ok({}))
    session = AsyncMock(spec=AsyncSession)
    found = await Sharing.get_inbox_medias_async(session=session, user_id=1)
    assert found.is_ok(), found.info()
    assert [media.publicId for media in found.result().medias] == ["station", "artist"]
    stations.assert_awaited_once_with(session=session, public_ids=["station"])


async def test_access_failure_never_hydrates(monkeypatch: pytest.MonkeyPatch) -> None:
    from core.framework.media.coreMedia import CoreMedia

    monkeypatch.setattr(
        LibrarySearchAccess,
        "medias_async",
        AsyncMock(return_value=Result(code=ResultCode.GENERAL_ERROR, message="offline")),
    )
    hydrate = AsyncMock()
    monkeypatch.setattr(CoreMedia, "get_songs_async", hydrate)
    found = await LibrarySearch.songs_async(
        session=AsyncMock(spec=AsyncSession), user_id=1, query="song"
    )
    assert found.is_not_ok()
    hydrate.assert_not_awaited()


async def test_hydration_is_one_core_batch_and_preserves_page_order(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from core.framework.models.collection import CollectionRecord
    from core.responses.baseAlbumWithoutSongsResponse import BaseAlbumWithoutSongsResponse
    from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse

    album = BaseAlbumWithoutSongsResponse(
        provider="fixture",
        publicId="album",
        name="Album",
        url="/album/album",
        providerUrl="",
        artists=[],
        releaseDate="",
        imageUrl="cover",
        dominantColor="",
    )

    def song(id: str) -> BaseSongWithAlbumResponse:
        return BaseSongWithAlbumResponse(
            provider="fixture",
            publicId=id,
            providerUrl="",
            name=id,
            artists=[],
            audioUrl=None,
            downloaded=False,
            imageUrl="cover",
            dominantColor="",
            duration_ms=1000,
            discNumber=1,
            trackNumber=1,
            album=album,
        )

    records = [
        CollectionRecord(
            id=i,
            public_id=f"song-{i}",
            provider_id=1 if i != 2 else 2,
            media_type_key=4,
            name="Song",
        )
        for i in (1, 2, 3)
    ]
    monkeypatch.setattr(
        LibrarySearchAccess,
        "medias_async",
        AsyncMock(return_value=Result(code=ResultCode.OK, message="OK", result=(records, 10))),
    )
    from core.framework.media.coreMedia import CoreMedia

    core_songs = AsyncMock(
        return_value=Result(
            code=ResultCode.OK,
            message="OK",
            result=[song("song-3"), song("song-1"), song("song-2")],
        )
    )
    monkeypatch.setattr(CoreMedia, "get_songs_async", core_songs)
    from core.access.contentRatingAccess import ContentRatingAccess

    ratings = AsyncMock(return_value=Result(code=ResultCode.OK, message="OK", result={}))
    monkeypatch.setattr(ContentRatingAccess, "get_batch_async", ratings)
    session = AsyncMock(spec=AsyncSession)
    found = await LibrarySearch.songs_async(
        session=session, user_id=1, query="song", offset=3, limit=3
    )
    ratings.assert_awaited_once_with(
        session=session, public_ids=["song-1", "album", "song-2", "song-3"]
    )
    assert found.is_ok(), found.info()
    page = found.result()
    assert [song.publicId for song in page.songs] == ["song-1", "song-2", "song-3"]
    assert page.total == 10 and page.hasMore and page.offset == 3
    core_songs.assert_awaited_once_with(session=session, public_ids=["song-1", "song-2", "song-3"])
