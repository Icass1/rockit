"""Songs and videos go to clients as ids of shared album and artist rows."""

from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.syncAccess import SyncAccess, SyncChangeRecord
from core.framework.sync.features.media.mediaImpact import SyncImpactResolver
from core.framework.sync.features.media.mediaRows import (
    ALBUMS_TABLE,
    ARTISTS_TABLE,
    split_playable,
)
from core.responses.baseAlbumWithoutSongsResponse import BaseAlbumWithoutSongsResponse
from core.responses.baseArtistResponse import BaseArtistResponse
from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from core.responses.baseStationResponse import BaseStationResponse
from core.responses.baseVideoResponse import BaseVideoResponse
from core.types.sync.syncRows import SyncAlbumRow, SyncMediaRow
from result import Result


def _artist(public_id: str) -> BaseArtistResponse:
    return BaseArtistResponse(
        provider="rockit",
        publicId=public_id,
        url=f"/artist/{public_id}",
        providerUrl="",
        name=f"Artist {public_id}",
        imageUrl="",
        dominantColor="",
    )


def _album(public_id: str, artists: list[BaseArtistResponse]) -> BaseAlbumWithoutSongsResponse:
    return BaseAlbumWithoutSongsResponse(
        provider="rockit",
        publicId=public_id,
        url=f"/album/{public_id}" if public_id else "",
        providerUrl="",
        name=f"Album {public_id}",
        artists=artists,
        releaseDate="",
        imageUrl="",
        dominantColor="",
    )


def _song(public_id: str, album: BaseAlbumWithoutSongsResponse) -> BaseSongWithAlbumResponse:
    return BaseSongWithAlbumResponse(
        provider="rockit",
        publicId=public_id,
        providerUrl="",
        name=f"Song {public_id}",
        artists=[_artist("ar2")],
        audioUrl=None,
        downloaded=False,
        imageUrl="",
        dominantColor="",
        duration_ms=1000,
        discNumber=1,
        trackNumber=1,
        album=album,
    )


def test_a_song_points_at_its_album_and_artists_rows() -> None:
    catalog: dict[tuple[str, str], dict[str, Any]] = {}
    data = _song(
        public_id="s1", album=_album(public_id="al1", artists=[_artist("ar1")])
    ).model_dump(mode="json")
    split_playable(data=data, catalog=catalog)

    row = SyncMediaRow.model_validate({"publicId": "s1", "media": data})
    assert row.media.type == "song"
    assert data["albumPublicId"] == "al1"
    assert data["artistPublicIds"] == ["ar2"]
    assert "album" not in data and "artists" not in data
    assert set(catalog) == {(ALBUMS_TABLE, "al1"), (ARTISTS_TABLE, "ar1"), (ARTISTS_TABLE, "ar2")}
    album = SyncAlbumRow.model_validate(catalog[(ALBUMS_TABLE, "al1")])
    assert album.artistPublicIds == ["ar1"]
    BaseArtistResponse.model_validate(catalog[(ARTISTS_TABLE, "ar1")])


def test_songs_of_one_album_share_its_row() -> None:
    catalog: dict[tuple[str, str], dict[str, Any]] = {}
    album = _album(public_id="al1", artists=[_artist("ar1")])
    for public_id in ("s1", "s2", "s3"):
        split_playable(
            data=_song(public_id=public_id, album=album).model_dump(mode="json"), catalog=catalog
        )
    assert sorted(catalog) == [
        (ALBUMS_TABLE, "al1"),
        (ARTISTS_TABLE, "ar1"),
        (ARTISTS_TABLE, "ar2"),
    ]


def test_a_song_without_an_album_has_no_album_row() -> None:
    catalog: dict[tuple[str, str], dict[str, Any]] = {}
    data = _song(public_id="s1", album=_album(public_id="", artists=[])).model_dump(mode="json")
    split_playable(data=data, catalog=catalog)
    assert data["albumPublicId"] is None
    assert set(catalog) == {(ARTISTS_TABLE, "ar2")}
    SyncMediaRow.model_validate({"publicId": "s1", "media": data})


def test_videos_point_at_artists_and_stations_stay_whole() -> None:
    catalog: dict[tuple[str, str], dict[str, Any]] = {}
    video = BaseVideoResponse(
        provider="youtube",
        publicId="v1",
        providerUrl="",
        name="Video",
        imageUrl="",
        dominantColor="",
        duration_ms=None,
        artists=[_artist("ar3")],
        downloaded=False,
    ).model_dump(mode="json")
    split_playable(data=video, catalog=catalog)
    assert video["artistPublicIds"] == ["ar3"]
    SyncMediaRow.model_validate({"publicId": "v1", "media": video})

    station = BaseStationResponse(
        provider="radio", publicId="r1", providerUrl="", name="Radio", imageUrl=""
    ).model_dump(mode="json")
    before = dict(station)
    split_playable(data=station, catalog=catalog)
    assert station == before
    assert set(catalog) == {(ARTISTS_TABLE, "ar3")}


def _change(table: str, row: dict[str, Any]) -> SyncChangeRecord:
    return SyncChangeRecord(seq=1, table_name=table, op="U", row_data=row, old_data=None)


@pytest.mark.asyncio
async def test_album_edits_mark_the_album_for_its_songs(monkeypatch: pytest.MonkeyPatch) -> None:
    async def credited(session: AsyncSession, artist_ids: list[int]) -> Result[list[int]]:
        assert artist_ids == [7]
        return Result[list[int]].ok([30])

    monkeypatch.setattr(SyncAccess, "credited_media_async", staticmethod(credited))
    impact = await SyncImpactResolver.resolve_async(
        session=None,  # type: ignore[arg-type]
        user_id=1,
        changes=[
            _change("album", {"id": 10}),
            _change("album_artist", {"album_id": 11, "artist_id": 7}),
            _change("artist", {"id": 7}),
            _change("playlist", {"id": 20}),
            _change("song", {"id": 40, "album_id": 12}),
        ],
    )
    assert impact.result().albums == {10, 11, 30}
    assert {10, 11, 20, 30, 40, 12} <= impact.result().entities
