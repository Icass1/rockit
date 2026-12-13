"""Real PostgreSQL coverage for catalog backfill, synchronization and authorization."""

from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from typing import Any
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import insert, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.catalogAccess import CatalogAccess
from core.access.collectionAccess import CollectionAccess
from core.access.db.shared_metadata import shared_metadata
from core.framework import providers
from core.framework.media.catalog import Catalog
from core.framework.media.catalogRebuild import CatalogRebuild
from core.framework.media.collection import Collection
from core.framework.media.details import MediaDetails
from core.responses.baseSongWithAlbumResponse import BaseSongWithAlbumResponse
from default.framework.coreMedia import core_media as default_core_media
from radioBrowser.framework.coreMedia import core_media as radio_core_media
from result import Result
from rockit.framework.coreMedia import core_media as rockit_core_media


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
    synced = await rockit_core_media.publish_async(session=session, media_ids=[101])
    assert synced.is_ok(), synced.info()


_CATALOG_TABLES = (
    "media_summary",
    "album",
    "song",
    "video",
    "playlist",
    "artist",
    "media_artist",
    "genre",
    "artist_genre",
    "collection_item",
    "playlist_contributor",
    "collection_item_disabled",
    "collection_item_expanded",
    "station",
    "station_country",
    "station_codec",
    "station_tag",
    "station_tag_link",
)


async def catalog_snapshot(session: AsyncSession) -> dict[str, list[tuple[Any, ...]]]:
    snapshot: dict[str, list[tuple[Any, ...]]] = {}
    for table in _CATALOG_TABLES:
        rows = await session.execute(text(f"SELECT * FROM core.{table}"))
        snapshot[table] = sorted((tuple(row) for row in rows), key=repr)
    return snapshot


async def assert_core_matches_rebuild(session: AsyncSession) -> None:
    """Incremental publishes must leave core exactly as a full rebuild would."""
    incremental = await catalog_snapshot(session=session)
    rebuilt = await CatalogRebuild.rebuild_async(session=session)
    assert rebuilt.is_ok(), rebuilt.info()
    assert await catalog_snapshot(session=session) == incremental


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
    stale = await Catalog.summaries_async(session=database, public_ids=["catalog-song"])
    assert stale.is_ok() and stale.result()["catalog-song"].name == "Catalog song"
    synced = await rockit_core_media.publish_async(session=database, media_ids=[101])
    assert synced.is_ok(), synced.info()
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
    synced = await default_core_media.publish_async(session=database, media_ids=[102])
    assert synced.is_ok(), synced.info()
    denied = await Catalog.summaries_async(
        session=database, public_ids=["catalog-playlist"], user_id=2
    )
    assert denied.is_ok() and denied.result() == {}
    await add(
        database,
        "default_schema.playlist_contributor",
        dict(playlist_id=102, user_id=2, role_key=2),
    )
    synced = await default_core_media.publish_async(session=database, media_ids=[102])
    assert synced.is_ok(), synced.info()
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
    synced = await default_core_media.publish_items_async(session=database, item_ids=[1, 2])
    assert synced.is_ok(), synced.info()
    entries = await CollectionAccess.entries_async(session=database, parent_id=102, user_id=2)
    assert entries.is_ok(), entries.info()
    assert [(entry.position, entry.expanded) for entry in entries.result()[0]] == [(3, True)]
    owner = await CollectionAccess.entries_async(session=database, parent_id=102, user_id=1)
    assert owner.is_ok() and owner.result()[1] == 2
    await assert_core_matches_rebuild(session=database)
    await database.execute(
        text("DELETE FROM default_schema.playlist_contributor WHERE playlist_id=102 AND user_id=2")
    )
    synced = await default_core_media.publish_async(session=database, media_ids=[102])
    assert synced.is_ok(), synced.info()
    revoked = await Collection.metadata_async(
        session=database, public_id="catalog-playlist", user_id=2
    )
    assert revoked.is_not_ok()
    await database.execute(
        text("DELETE FROM default_schema.user_disabled_playlist_media WHERE playlist_media_id=1")
    )
    await database.execute(text("DELETE FROM default_schema.playlist_media WHERE id=1"))
    synced = await default_core_media.publish_async(session=database, media_ids=[102])
    assert synced.is_ok(), synced.info()
    assert (
        await database.scalar(text("SELECT count(*) FROM core.collection_item WHERE parent_id=102"))
        == 1
    )
    assert await database.scalar(text("SELECT count(*) FROM core.media WHERE id=101")) == 1


async def test_requested_rebuild_is_idempotent_and_restores_basic_rows(
    database: AsyncSession,
) -> None:
    await seed_song(session=database)
    await database.execute(text("DELETE FROM core.media_summary WHERE id=101"))
    assert await database.scalar(text("SELECT count(*) FROM core.media_summary WHERE id=101")) == 0
    # Migration 12 queued a rebuild of every business when the fixture applied migrations.
    assert await database.scalar(text("SELECT business FROM core.catalog_rebuild_request")) == "*"
    first = await CatalogRebuild.run_requested_async(session=database)
    assert first.is_ok(), first.info()
    assert first.result() >= 1
    second = await CatalogRebuild.run_requested_async(session=database)
    assert second.is_ok() and second.result() == 0
    restored = await Catalog.summaries_async(session=database, public_ids=["catalog-song"])
    assert restored.is_ok() and restored.result()["catalog-song"].name == "Catalog song"
    assert (
        await database.scalar(text("SELECT count(*) FROM core.media_artist WHERE media_id=101"))
        == 1
    )
    await database.execute(text("UPDATE rockit.song SET name='Edited outside' WHERE id=101"))
    repaired = await CatalogRebuild.rebuild_async(session=database, business="rockit")
    assert repaired.is_ok(), repaired.info()
    fixed = await Catalog.summaries_async(session=database, public_ids=["catalog-song"])
    assert fixed.is_ok() and fixed.result()["catalog-song"].name == "Edited outside"
    unknown = await CatalogRebuild.rebuild_async(session=database, business="missing")
    assert unknown.is_not_ok()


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

    @asynccontextmanager
    async def detail_scope() -> AsyncGenerator[AsyncSession]:
        async with database.begin_nested():
            yield database

    detail = await MediaDetails.get_async(
        session=database, public_id="catalog-song", user_id=1, session_scope=detail_scope
    )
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
    failed = await MediaDetails.get_async(
        session=database, public_id="catalog-song", user_id=1, session_scope=detail_scope
    )
    assert failed.is_ok() and failed.result().status == "error"
    assert await database.scalar(select(shared_metadata.tables["core.song"].c.id)) == 101


async def test_storage_and_radio_metadata_are_updated_explicitly(
    database: AsyncSession,
) -> None:
    await add(
        database,
        "core.provider",
        dict(id=3, name="Radio", module="radioBrowser.framework.provider.radioBrowserProvider"),
    )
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
    synced = await radio_core_media.publish_async(session=database, media_ids=[201])
    assert synced.is_ok(), synced.info()
    radio = await Catalog.summaries_async(session=database, public_ids=["catalog-radio"])
    assert radio.is_ok(), radio.info()
    station = radio.result()["catalog-radio"]
    assert station.type == "station" and station.countryCode == "ES" and station.tags == "Jazz"
    assert station.codec == "AAC" and station.streamUrl == "https://example.test/stream"
    await database.execute(text("UPDATE radio_browser.country SET name='España' WHERE id=1"))
    synced = await radio_core_media.publish_async(session=database, media_ids=[201])
    assert synced.is_ok(), synced.info()
    updated = await CatalogAccess.read_async(session=database, public_ids=["catalog-radio"])
    assert updated.is_ok() and updated.result().media["catalog-radio"]["country"] == "España"


async def test_provider_write_methods_keep_core_current(database: AsyncSession) -> None:
    from default.access.playlistAccess import PlaylistAccess
    from rockit.access.rockitAccess import RockitAccess
    from rockit.framework.provider.rockitProvider import RockItProvider

    created = await RockitAccess.create_song_async(
        session=database,
        name="Uploaded song",
        artist_names=["Local artist"],
        provider_id=2,
        image_id=1,
        duration_ms=120000,
        disc_number=1,
        track_number=1,
        storage_object_id=1,
    )
    assert created.is_ok(), created.info()
    song_id = created.result().id
    synced = await rockit_core_media.publish_async(session=database, media_ids=[song_id])
    assert synced.is_ok(), synced.info()
    public_id = await database.scalar(
        text("SELECT public_id FROM core.media WHERE id=:id"), {"id": song_id}
    )
    assert isinstance(public_id, str)
    edited = await RockItProvider().apply_metadata_review_async(
        session=database,
        public_id=public_id,
        changes={"title": "Edited title", "artist": "Another artist"},
    )
    assert edited.is_ok(), edited.info()
    found = await Catalog.summaries_async(session=database, public_ids=[public_id])
    assert found.is_ok(), found.info()
    item = found.result()[public_id]
    assert isinstance(item, BaseSongWithAlbumResponse)
    assert item.name == "Edited title"
    assert item.artists[0].name == "Another artist"
    playlist = await PlaylistAccess.create_playlist_async(
        session=database,
        name="Private",
        owner_id=1,
        provider_id=1,
        image_id=1,
        is_public=False,
    )
    assert playlist.is_ok(), playlist.info()
    playlist_id = playlist.result().id
    synced = await default_core_media.publish_async(session=database, media_ids=[playlist_id])
    assert synced.is_ok(), synced.info()
    linked = await PlaylistAccess.add_media_to_playlist_async(
        session=database, playlist_id=playlist_id, media_id=song_id
    )
    assert linked.is_ok(), linked.info()
    entry_id = linked.result().id
    synced = await default_core_media.publish_items_async(session=database, item_ids=[entry_id])
    assert synced.is_ok(), synced.info()
    added = await PlaylistAccess.add_contributor_async(
        session=database, playlist_id=playlist_id, user_id=2, role_key=2
    )
    assert added.is_ok(), added.info()
    synced = await default_core_media.publish_async(session=database, media_ids=[playlist_id])
    assert synced.is_ok(), synced.info()
    disabled = await PlaylistAccess.disable_media_for_user_async(
        session=database, user_id=2, playlist_media_id=entry_id
    )
    assert disabled.is_ok(), disabled.info()
    synced = await default_core_media.publish_items_async(session=database, item_ids=[entry_id])
    assert synced.is_ok(), synced.info()
    hidden = await CollectionAccess.entries_async(
        session=database, parent_id=playlist_id, user_id=2
    )
    assert hidden.is_ok() and hidden.result()[1] == 0
    enabled = await PlaylistAccess.enable_media_for_user_async(
        session=database, user_id=2, playlist_media_id=entry_id
    )
    assert enabled.is_ok(), enabled.info()
    synced = await default_core_media.publish_items_async(session=database, item_ids=[entry_id])
    assert synced.is_ok(), synced.info()
    visible = await CollectionAccess.entries_async(
        session=database, parent_id=playlist_id, user_id=2
    )
    assert visible.is_ok() and visible.result()[1] == 1
    await assert_core_matches_rebuild(session=database)
    revoked = await PlaylistAccess.remove_contributor_async(
        session=database, playlist_id=playlist_id, user_id=2
    )
    assert revoked.is_ok(), revoked.info()
    synced = await default_core_media.publish_async(session=database, media_ids=[playlist_id])
    assert synced.is_ok(), synced.info()
    denied = await Collection.metadata_async(
        session=database, public_id=playlist.result().core_playlist.public_id, user_id=2
    )
    assert denied.is_not_ok()
    deleted = await PlaylistAccess.delete_playlist_async(session=database, playlist_id=playlist_id)
    assert deleted.is_ok(), deleted.info()
    synced = await default_core_media.publish_async(session=database, media_ids=[playlist_id])
    assert synced.is_ok(), synced.info()
    assert (
        await database.scalar(
            text("SELECT count(*) FROM core.playlist WHERE id=:id"), {"id": playlist_id}
        )
        == 0
    )


@pytest.mark.parametrize(
    "module,schema",
    [
        ("spotify", "spotify"),
        ("spotifyScrapper", "spotify_scrapper"),
        ("youtubeMusic", "youtube_music"),
    ],
)
async def test_music_provider_download_writes_update_core(
    database: AsyncSession, module: str, schema: str
) -> None:
    from importlib import import_module

    # Seed provider records directly, then use the real provider write entry points.
    await add(
        database,
        "core.provider",
        dict(id=3, name=module, module=f"{module}.framework.provider.{module}Provider"),
    )
    for media_id, kind in [(301, 1), (302, 2), (303, 4)]:
        await add(
            database,
            "core.media",
            dict(id=media_id, public_id=f"{module}-{media_id}", provider_id=3, media_type_key=kind),
        )
    identity = "youtube_id" if module == "youtubeMusic" else "spotify_id"
    artist_fields = {} if module == "youtubeMusic" else {"followers": 0, "popularity": 0}
    await add(
        database,
        f"{schema}.artist",
        dict(id=301, name="Artist", image_id=1, **{identity: "artist"}, **artist_fields),
    )
    album_fields = (
        dict(title="Album", release_date="2026")
        if module == "youtubeMusic"
        else dict(name="Album", release_date="2026", popularity=0, disc_count=1)
    )
    await add(
        database, f"{schema}.album", dict(id=302, image_id=1, **{identity: "album"}, **album_fields)
    )
    track_fields = (
        dict(title="Song", image_id=1)
        if module == "youtubeMusic"
        else dict(name="Song", isrc="TEST")
    )
    await add(
        database,
        f"{schema}.track",
        dict(
            id=303,
            album_id=302,
            duration_ms=120000,
            track_number=1,
            disc_number=1,
            **{identity: "track"},
            **track_fields,
        ),
    )
    link = "track_artists" if module == "youtubeMusic" else "track_artist"
    await add(database, f"{schema}.{link}", dict(track_id=303, artist_id=301))
    update_core = import_module(f"{module}.framework.coreMedia").core_media.publish_async
    seeded = await update_core(session=database, media_ids=[301, 302, 303])
    assert seeded.is_ok(), seeded.info()
    writer = (
        import_module(f"{module}.access.youtubeMusicAccess").YoutubeMusicAccess
        if module == "youtubeMusic"
        else import_module(f"{module}.access.trackAccess").TrackAccess
    )
    kwargs = {} if module == "youtubeMusic" else {"download_url": "https://example.test/download"}
    updated = await writer.update_track_path_async(
        session=database, track_id=303, storage_object_id=1, **kwargs
    )
    assert updated.is_ok(), updated.message()
    # Provider access does not write core; its framework publishes the change.
    assert (
        await database.scalar(text("SELECT storage_object_id FROM core.song WHERE id=303")) is None
    )
    synced = await update_core(session=database, media_ids=[303])
    assert synced.is_ok(), synced.info()
    assert await database.scalar(text("SELECT storage_object_id FROM core.song WHERE id=303")) == 1
    from core.access.providerStorage import provider_storage

    storage = provider_storage
    cleared = await storage.clear_files_async(session=database, media_ids=[303])
    assert cleared.is_ok(), cleared.info()
    assert (
        await database.scalar(text("SELECT storage_object_id FROM core.song WHERE id=303")) is None
    )
    if module != "youtubeMusic":
        await add(database, f"{schema}.genre", dict(id=1, name="Jazz"))
        await add(database, f"{schema}.artist_genre", dict(artist_id=301, genre_id=1))
        refreshed = await update_core(session=database, media_ids=[301])
        assert refreshed.is_ok(), refreshed.info()
        assert (
            await database.scalar(
                text("SELECT count(*) FROM core.artist_genre WHERE artist_key=:key"),
                {"key": f"{schema}.artist:301"},
            )
            == 1
        )
    if module in ("spotify", "youtubeMusic"):
        review = import_module(
            f"{module}.framework.provider.{module[0].lower() + module[1:]}Provider"
        )
        reviewer = (
            review.YoutubeMusicProvider() if module == "youtubeMusic" else review.SpotifyProvider()
        )
        renamed = await reviewer.apply_metadata_review_async(
            session=database, public_id=f"{module}-303", changes={"title": "Reviewed song"}
        )
        assert renamed.is_ok(), renamed.info()
        assert (
            await database.scalar(text("SELECT name FROM core.media_summary WHERE id=303"))
            == "Reviewed song"
        )
    await assert_core_matches_rebuild(session=database)


async def test_youtube_download_writes_update_core(database: AsyncSession) -> None:
    from youtube.framework.coreMedia import core_media as youtube_core_media
    from youtube.framework.video import Video as VideoAccess

    await add(
        database,
        "core.provider",
        dict(id=3, name="YouTube", module="youtube.framework.provider.yotubeProvider"),
    )
    for media_id, kind in [(401, 1), (402, 5)]:
        await add(
            database,
            "core.media",
            dict(id=media_id, public_id=f"youtube-{media_id}", provider_id=3, media_type_key=kind),
        )
    await add(
        database, "youtube.channel", dict(id=401, youtube_id="channel", name="Channel", image_id=1)
    )
    await add(
        database,
        "youtube.video",
        dict(
            id=402,
            youtube_id="video",
            name="Video",
            image_id=1,
            channel_id=401,
            youtube_url="https://example.test/video",
            duration_ms=60000,
        ),
    )
    copied = await youtube_core_media.publish_async(session=database, media_ids=[401, 402])
    assert copied.is_ok(), copied.info()
    updated = await VideoAccess.update_video_path_async(
        session=database, video_id=402, storage_object_id=1
    )
    assert updated.is_ok(), updated.message()
    duration = await VideoAccess.update_video_real_duration_async(
        session=database, video_id=402, real_duration_ms=61000
    )
    assert duration.is_ok(), duration.message()
    assert (
        await database.execute(
            text("SELECT storage_object_id, real_duration_ms FROM core.video WHERE id=402")
        )
    ).one() == (1, 61000)
    cleared = await VideoAccess.clear_video_paths_async(session=database, video_id=402)
    assert cleared.is_ok(), cleared.message()
    assert (
        await database.scalar(text("SELECT storage_object_id FROM core.video WHERE id=402")) is None
    )
    await assert_core_matches_rebuild(session=database)


async def test_radio_import_methods_update_core(database: AsyncSession) -> None:
    from radioBrowser.access.radioAccess import RadioAccess

    await add(
        database,
        "core.provider",
        dict(id=3, name="Radio", module="radioBrowser.framework.provider.radioBrowserProvider"),
    )
    single = await RadioAccess.get_or_create_station_async(
        session=database,
        radio_id="single",
        name="Single station",
        stream_url="https://example.test/stream",
        provider_id=3,
        country="Spain",
        country_code="ES",
        codec="AAC",
        tags=["Jazz"],
    )
    assert single.is_ok(), single.info()
    synced = await radio_core_media.publish_async(session=database, media_ids=[single.result().id])
    assert synced.is_ok(), synced.info()
    bulk = await RadioAccess.batch_get_or_create_all_async(
        session=database,
        provider_id=3,
        stations_data=[
            dict(
                radio_id="bulk",
                name="Bulk station",
                stream_url="https://example.test/bulk",
                country="Spain",
                country_code="ES",
                codec="AAC",
                tags=["Jazz"],
            )
        ],
    )
    assert bulk.is_ok(), bulk.info()
    synced = await radio_core_media.publish_async(
        session=database, media_ids=[station.id for station in bulk.result().values()]
    )
    assert synced.is_ok(), synced.info()
    assert (
        await database.execute(text("SELECT name FROM core.media_summary ORDER BY name"))
    ).scalars().all() == ["Bulk station", "Single station"]
    assert await database.scalar(text("SELECT count(*) FROM core.station_tag_link")) == 2
    await assert_core_matches_rebuild(session=database)


async def test_provider_framework_cannot_replace_another_providers_core_data(
    database: AsyncSession,
) -> None:
    await seed_song(session=database)
    unchanged = await default_core_media.publish_async(
        session=database, media_ids=[101], public_ids=["catalog-song"]
    )
    assert unchanged.is_ok(), unchanged.info()
    found = await Catalog.summaries_async(session=database, public_ids=["catalog-song"])
    assert found.is_ok(), found.info()
    song = found.result()["catalog-song"]
    assert isinstance(song, BaseSongWithAlbumResponse)
    assert song.name == "Catalog song" and song.artists[0].name == "Catalog Artist"


async def test_item_publishing_touches_only_the_named_entries(database: AsyncSession) -> None:
    await seed_song(session=database)
    await add(
        database,
        "core.media",
        dict(id=102, public_id="item-playlist", provider_id=1, media_type_key=3),
    )
    await add(
        database,
        "default_schema.playlist",
        dict(id=102, name="Item playlist", image_id=1, owner_id=1, is_public=True),
    )
    for item in (1, 2, 3):
        await add(
            database,
            "default_schema.playlist_media",
            dict(id=item, playlist_id=102, media_id=101, position=item),
        )
    synced = await default_core_media.publish_async(session=database, media_ids=[102])
    assert synced.is_ok(), synced.info()
    # Change two entries in the provider; only entry 2 is republished.
    await database.execute(
        text("UPDATE default_schema.playlist_media SET position=position+10 WHERE id IN (2, 3)")
    )
    await add(
        database,
        "default_schema.user_playlist_media_expanded",
        dict(playlist_media_id=2, playlist_id=102, user_id=1, is_expanded=True),
    )
    await database.execute(text("DELETE FROM default_schema.playlist_media WHERE id=1"))
    published = await default_core_media.publish_items_async(session=database, item_ids=[1, 2])
    assert published.is_ok(), published.info()
    rows = await database.execute(
        text(
            "SELECT source_key, position FROM core.collection_item WHERE parent_id=102 "
            "ORDER BY source_key"
        )
    )
    assert [tuple(row) for row in rows] == [
        ("default_schema.playlist_media:2", 12),
        ("default_schema.playlist_media:3", 3),  # Untouched until it is published.
    ]
    assert (
        await database.scalar(
            text("SELECT is_expanded FROM core.collection_item_expanded WHERE user_id=1")
        )
        is True
    )
    unsupported = await rockit_core_media.publish_items_async(session=database, item_ids=[1])
    assert unsupported.is_not_ok()
