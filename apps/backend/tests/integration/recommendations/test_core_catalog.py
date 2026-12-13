"""Real PostgreSQL coverage for catalog backfill, synchronization and authorization."""

from typing import Any
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import insert, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.catalogAccess import CatalogAccess
from core.access.catalogProjection import statements
from core.access.collectionAccess import CollectionAccess
from core.access.db.shared_metadata import shared_metadata
from core.framework import providers
from core.framework.media.catalog import Catalog
from core.framework.media.collection import Collection
from core.framework.media.details import MediaDetails
from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from result import Result


async def add(session: AsyncSession, table: str, values: dict[str, Any]) -> None:
    await session.execute(insert(shared_metadata.tables[table]), values)


async def seed_song(session: AsyncSession) -> None:
    await add(
        session,
        "core.media",
        dict(id=101, public_id="catalog-song", provider_id=2, media_type_key=4),
    )
    await add(session, "rockit.artist", dict(id=101, name="Catalog Artist", image_id=1))
    await add(
        session,
        "rockit.song",
        dict(
            id=101,
            name="Catalog song",
            duration_ms=180000,
            storage_object_id=1,
            image_id=1,
            disc_number=1,
            track_number=1,
        ),
    )
    await add(session, "rockit.song_artists", dict(song_id=101, artist_id=101))


async def test_core_reads_survive_disabled_provider_and_follow_transactional_edits(
    database: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    from core.framework.user.user import User

    await seed_song(session=database)
    await add(database, "core.user_library_media", dict(user_id=1, media_id=101))
    await database.commit()
    monkeypatch.setattr(providers, "_providers", [])
    remote = AsyncMock(side_effect=AssertionError("Browsing must not resolve providers"))
    monkeypatch.setattr(providers, "find_media_provider", remote)
    library = await User.get_user_library_medias(session=database, user_id=1)
    assert library.is_ok(), library.info()
    song = library.result()[0].item
    assert isinstance(song, BaseSongWithAlbumResponse)
    assert song.name == "Catalog song" and song.artists[0].name == "Catalog Artist"
    assert song.audioUrl and song.downloaded
    remote.assert_not_called()
    await database.execute(
        update(shared_metadata.tables["rockit.artist"])
        .where(shared_metadata.tables["rockit.artist"].c.id == 101)
        .values(name="Renamed Artist")
    )
    await database.execute(text("UPDATE rockit.song SET name='Renamed song' WHERE id=101"))
    changed = await Catalog.summaries_async(session=database, public_ids=["catalog-song"])
    assert changed.is_ok(), changed.info()
    item = changed.result()["catalog-song"]
    assert isinstance(item, BaseSongWithAlbumResponse)
    assert item.name == "Renamed song" and item.artists[0].name == "Renamed Artist"
    await database.rollback()
    original = await Catalog.summaries_async(session=database, public_ids=["catalog-song"])
    assert original.is_ok() and original.result()["catalog-song"].name == "Catalog song"


async def test_collection_permissions_duplicates_disabled_and_expanded_state_follow_writes(
    database: AsyncSession,
) -> None:
    await seed_song(session=database)
    await add(
        database,
        "core.media",
        dict(id=102, public_id="catalog-playlist", provider_id=1, media_type_key=3),
    )
    await add(
        database,
        "default_schema.playlist",
        dict(id=102, name="Private catalog playlist", image_id=1, owner_id=1, is_public=False),
    )
    for position in (1, 2):
        await add(
            database,
            "default_schema.playlist_media",
            dict(id=position, playlist_id=102, media_id=101, position=position),
        )
    denied = await Catalog.summaries_async(
        session=database, public_ids=["catalog-playlist"], user_id=2
    )
    assert denied.is_ok() and denied.result() == {}
    await add(
        database,
        "default_schema.playlist_contributor",
        dict(playlist_id=102, user_id=2, role_key=2),
    )
    allowed = await Collection.page_async(session=database, public_id="catalog-playlist", user_id=2)
    assert allowed.is_ok(), allowed.info()
    assert len(allowed.result().items) == 2  # Repeated occurrences survive.
    await add(
        database,
        "default_schema.user_disabled_playlist_media",
        dict(playlist_media_id=1, user_id=2),
    )
    await add(
        database,
        "default_schema.user_playlist_media_expanded",
        dict(playlist_media_id=2, playlist_id=102, user_id=2, is_expanded=True),
    )
    await database.execute(text("UPDATE default_schema.playlist_media SET position=3 WHERE id=2"))
    entries = await CollectionAccess.entries_async(session=database, parent_id=102, user_id=2)
    assert entries.is_ok(), entries.info()
    assert [(entry.position, entry.expanded) for entry in entries.result()[0]] == [(3, True)]
    owner = await CollectionAccess.entries_async(session=database, parent_id=102, user_id=1)
    assert owner.is_ok() and owner.result()[1] == 2
    await database.execute(
        text("DELETE FROM default_schema.playlist_contributor WHERE playlist_id=102 AND user_id=2")
    )
    revoked = await Collection.metadata_async(
        session=database, public_id="catalog-playlist", user_id=2
    )
    assert revoked.is_not_ok()
    await database.execute(
        text("DELETE FROM default_schema.user_disabled_playlist_media WHERE playlist_media_id=1")
    )
    await database.execute(text("DELETE FROM default_schema.playlist_media WHERE id=1"))
    assert (
        await database.scalar(text("SELECT count(*) FROM core.collection_item WHERE parent_id=102"))
        == 1
    )
    assert await database.scalar(text("SELECT count(*) FROM core.media WHERE id=101")) == 1


async def test_backfill_is_idempotent_and_rebuilds_existing_basic_rows(
    database: AsyncSession,
) -> None:
    await seed_song(session=database)
    await database.execute(text("DELETE FROM core.media_summary WHERE id=101"))
    assert await database.scalar(text("SELECT count(*) FROM core.media_summary WHERE id=101")) == 0
    for _ in range(2):
        for statement in statements():
            await database.execute(text(statement))
    restored = await Catalog.summaries_async(session=database, public_ids=["catalog-song"])
    assert restored.is_ok() and restored.result()["catalog-song"].name == "Catalog song"
    assert (
        await database.scalar(text("SELECT count(*) FROM core.media_artist WHERE media_id=101"))
        == 1
    )


async def test_bulk_catalog_lookup_does_not_expand_one_bind_parameter_per_identifier(
    database: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await seed_song(session=database)
    execute = AsyncMock(wraps=database.execute)
    monkeypatch.setattr(database, "execute", execute)
    # More IDs than asyncpg permits as individual bind parameters.
    found = await CatalogAccess.read_async(
        session=database,
        public_ids=[f"missing-{i}" for i in range(33000)] + ["catalog-song"],
    )
    assert found.is_ok(), found.info()
    assert list(found.result().media) == ["catalog-song"]
    assert execute.await_count <= 5


async def test_provider_details_are_optional_and_do_not_replace_core_fields(
    database: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await seed_song(session=database)
    monkeypatch.setattr(providers, "_providers", [])
    unavailable = await MediaDetails.get_async(
        session=database, public_id="catalog-song", user_id=1
    )
    assert unavailable.is_ok() and unavailable.result().status == "unavailable"
    from types import SimpleNamespace

    lookup = AsyncMock(
        return_value=Result[dict[str, Any]].ok(dict(genre="Jazz", name="Provider title"))
    )

    def find_provider(provider_id: int) -> SimpleNamespace:
        return SimpleNamespace(get_details_async=lookup)

    monkeypatch.setattr(providers, "find_media_provider", find_provider)

    detail = await MediaDetails.get_async(session=database, public_id="catalog-song", user_id=1)
    assert detail.is_ok() and detail.result().details["genre"] == "Jazz"
    core = await Catalog.summaries_async(session=database, public_ids=["catalog-song"])
    assert core.is_ok() and core.result()["catalog-song"].name == "Catalog song"
    from core.framework.provider.baseMediaProvider import BaseMediaProvider
    from spotify.responses.artistResponse import SpotifyArtistResponse

    base_song = core.result()["catalog-song"]
    assert isinstance(base_song, BaseSongWithAlbumResponse)
    enriched_song = base_song.model_copy(
        update=dict(
            artists=[
                SpotifyArtistResponse(
                    **base_song.artists[0].model_dump(),
                    genres=["Jazz"],
                )
            ]
        )
    )
    adapter = BaseMediaProvider()
    monkeypatch.setattr(
        adapter,
        "get_songs_async",
        AsyncMock(return_value=Result[list[BaseSongWithAlbumResponse]].ok([enriched_song])),
    )
    nested = await adapter.get_details_async(
        session=database, public_id="catalog-song", media_type_key=4, user_id=1
    )
    assert nested.is_ok() and nested.result()["artists"][0]["genres"] == ["Jazz"]
    lookup.side_effect = TimeoutError
    failed = await MediaDetails.get_async(session=database, public_id="catalog-song", user_id=1)
    assert failed.is_ok() and failed.result().status == "error"
    assert await database.scalar(select(shared_metadata.tables["core.song"].c.id)) == 101


async def test_storage_and_radio_metadata_are_projected_without_urls_in_core(
    database: AsyncSession,
) -> None:
    await add(database, "core.provider", dict(id=3, name="Radio", module="radioBrowser"))
    await add(database, "radio_browser.country", dict(id=1, name="Spain", country_code="ES"))
    await add(database, "radio_browser.codec", dict(id=1, name="AAC"))
    await add(database, "radio_browser.tag", dict(id=1, tag="Jazz"))
    await add(
        database,
        "core.media",
        dict(id=201, public_id="catalog-radio", provider_id=3, media_type_key=6),
    )
    await add(
        database,
        "radio_browser.station",
        dict(
            id=201,
            radio_id="test-station",
            name="Station",
            stream_url="https://example.test/stream",
            favicon_url="https://example.test/artwork",
            country_id=1,
            codec_id=1,
            bitrate=128,
        ),
    )
    await add(database, "radio_browser.station_tag", dict(station_id=201, tag_id=1))
    radio = await Catalog.summaries_async(session=database, public_ids=["catalog-radio"])
    assert radio.is_ok(), radio.info()
    station = radio.result()["catalog-radio"]
    assert station.type == "station" and station.countryCode == "ES" and station.tags == "Jazz"
    assert station.codec == "AAC" and station.streamUrl == "https://example.test/stream"
    await database.execute(text("UPDATE radio_browser.country SET name='España' WHERE id=1"))
    updated = await CatalogAccess.read_async(session=database, public_ids=["catalog-radio"])
    assert updated.is_ok() and updated.result().media["catalog-radio"]["country"] == "España"
