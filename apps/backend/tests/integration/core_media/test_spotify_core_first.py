"""Spotify media is created in core first; spotify keeps the original catalog data."""

from types import SimpleNamespace

from sqlalchemy import insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.album import CoreAlbumRow
from core.access.db.ormModels.artist_genre import CoreArtistGenreRow
from core.access.db.ormModels.media import CoreMediaRow
from core.access.db.ormModels.song import CoreSongRow
from core.access.db.ormModels.song_artist import CoreSongArtistRow
from core.access.db.shared_metadata import shared_metadata
from spotify.access.spotifyAccess import SpotifyAccess
from spotify.spotifyApiTypes.rawSpotifyApiAlbum import RawSpotifyApiAlbum
from spotify.spotifyApiTypes.rawSpotifyApiArtist import RawSpotifyApiArtist
from spotify.spotifyApiTypes.rawSpotifyApiTrack import RawSpotifyApiTrack


def credit(spotify_id: str) -> SimpleNamespace:
    """A source credit; only its Spotify id is read."""
    return SimpleNamespace(id=spotify_id)


async def test_spotify_track_is_created_in_core(database: AsyncSession) -> None:
    await database.execute(
        insert(shared_metadata.tables["core.provider"]),
        dict(id=3, name="Spotify", module="spotify"),
    )
    artist = await SpotifyAccess.get_or_create_artist(
        session=database,
        raw=RawSpotifyApiArtist(id="ar", name="Artist", images=[], genres=["jazz"]),
        provider_id=3,
        image_id=1,
    )
    assert artist.is_ok(), artist.info()
    artist_map = {"ar": artist.result()}
    album = await SpotifyAccess.get_or_create_album(
        session=database,
        raw=RawSpotifyApiAlbum.model_construct(
            id="al",
            name="Album",
            release_date="2026",
            artists=[credit("ar")],
            tracks=None,
            copyrights=None,
            images=[],
            popularity=0,
        ),
        artist_map=artist_map,
        provider_id=3,
        image_id=1,
    )
    assert album.is_ok(), album.info()
    track = await SpotifyAccess.get_or_create_track(
        session=database,
        raw=RawSpotifyApiTrack.model_construct(
            id="tr",
            name="Song",
            duration_ms=1000,
            disc_number=1,
            track_number=3,
            artists=[credit("ar")],
            external_ids=None,
            popularity=None,
            preview_url=None,
        ),
        artist_map=artist_map,
        album_row=album.result(),
        provider_id=3,
        is_explicit=False,
    )
    assert track.is_ok(), track.info()
    track_row, core_media = track.result()

    assert core_media.provider_url == "https://open.spotify.com/track/tr"
    assert core_media.is_explicit is False
    core_song = await database.get(CoreSongRow, track_row.id)
    assert core_song is not None
    assert (core_song.name, core_song.album_id, core_song.track_number) == (
        "Song",
        album.result().id,
        3,
    )
    assert await database.scalar(select(CoreSongArtistRow.artist_id)) == artist.result().id
    assert await database.get(CoreAlbumRow, album.result().id) is not None
    assert await database.scalar(select(CoreArtistGenreRow.artist_id)) == artist.result().id
    album_media = await database.get(CoreMediaRow, album.result().id)
    assert album_media is not None
    assert album_media.provider_url == "https://open.spotify.com/album/al"
