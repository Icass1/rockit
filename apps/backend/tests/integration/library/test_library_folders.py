"""Library folders keep their contents, owner and tree consistent in PostgreSQL."""

import json

import pytest
from sqlalchemy import insert, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from core.access.collectionAccess import shared_metadata
from core.access.db import migrations
from core.access.libraryFolderAccess import LibraryFolderAccess
from core.access.userAccess import UserAccess
from core.framework.user.libraryFolders import LibraryFolders
from core.responses.libraryFolderResponse import LibraryFolderResponse

pytestmark = pytest.mark.integration

OWNER_ID = 1
OTHER_ID = 2


async def _save_media(database: AsyncSession, count: int = 2) -> None:
    """Create media 1..count and save them in the owner's library."""
    await database.execute(
        insert(shared_metadata.tables["core.media"]),
        [
            dict(
                id=i, public_id=f"media-{i}", provider_id=1, media_type_key=1, explicit_manual=False
            )
            for i in range(1, count + 1)
        ],
    )
    await database.execute(
        insert(shared_metadata.tables["core.user_library_media"]),
        [dict(user_id=OWNER_ID, media_id=i) for i in range(1, count + 1)],
    )
    await database.commit()


async def _create(
    database: AsyncSession, name: str, parent: str | None = None, user_id: int = OWNER_ID
) -> LibraryFolderResponse:
    created = await LibraryFolders.create_folder_async(
        session=database, user_id=user_id, name=name, parent_public_id=parent, color=None
    )
    assert created.is_ok(), created.info()
    return created.result()


async def _locations(database: AsyncSession) -> dict[int, str]:
    result = await LibraryFolderAccess.get_media_folders_async(session=database, user_id=OWNER_ID)
    assert result.is_ok(), result.info()
    return result.result()


async def test_media_moves_between_folders_and_leaves_with_the_library(
    database: AsyncSession,
) -> None:
    await _save_media(database)
    live, acoustic = await _create(database, "Live"), await _create(database, "Acoustic")

    async def move(media: str, folder: str | None) -> int:
        result = await LibraryFolders.move_media_async(
            session=database, user_id=OWNER_ID, media_public_id=media, folder_public_id=folder
        )
        return result.get_http_code()

    assert await move("media-1", live.publicId) == 200
    assert await move("media-2", live.publicId) == 200
    assert await move("media-1", acoustic.publicId) == 200
    assert await _locations(database) == {1: acoustic.publicId, 2: live.publicId}
    assert await move("media-1", None) == 200
    assert await _locations(database) == {2: live.publicId}
    assert await move("media-1", "missing") == 404
    assert await move("missing", live.publicId) == 404

    removed = await UserAccess.remove_user_library_media(
        session=database, user_id=OWNER_ID, media_id=2
    )
    assert removed.is_ok(), removed.info()
    assert await _locations(database) == {}


async def test_folders_reject_loops_and_deleting_contents(database: AsyncSession) -> None:
    await _save_media(database)
    parent = await _create(database, "Live")
    child = await _create(database, "Acoustic", parent=parent.publicId)
    assert child.parentPublicId == parent.publicId

    async def update(folder: LibraryFolderResponse, destination: str | None) -> int:
        result = await LibraryFolders.update_folder_async(
            session=database,
            user_id=OWNER_ID,
            public_id=folder.publicId,
            name="Renamed",
            parent_public_id=destination,
            color="#ec167d",
        )
        return result.get_http_code()

    async def delete(folder: LibraryFolderResponse) -> int:
        result = await LibraryFolders.delete_folder_async(
            session=database, user_id=OWNER_ID, public_id=folder.publicId
        )
        return result.get_http_code()

    assert await update(parent, parent.publicId) == 400
    assert await update(parent, child.publicId) == 400
    assert await delete(parent) == 409
    assert await update(child, None) == 200
    assert await delete(parent) == 200

    moved = await LibraryFolders.move_media_async(
        session=database,
        user_id=OWNER_ID,
        media_public_id="media-1",
        folder_public_id=child.publicId,
    )
    assert moved.is_ok(), moved.info()
    assert await delete(child) == 409
    folders = await LibraryFolders.get_folders_async(session=database, user_id=OWNER_ID)
    assert folders.result() == [
        LibraryFolderResponse(publicId=child.publicId, name="Renamed", color="#ec167d")
    ]


async def test_folders_belong_to_one_user(database: AsyncSession) -> None:
    await _save_media(database)
    foreign = await _create(database, "Private", user_id=OTHER_ID)
    for result in (
        await LibraryFolders.create_folder_async(
            session=database,
            user_id=OWNER_ID,
            name="Inside",
            parent_public_id=foreign.publicId,
            color=None,
        ),
        await LibraryFolders.delete_folder_async(
            session=database, user_id=OWNER_ID, public_id=foreign.publicId
        ),
        await LibraryFolders.move_media_async(
            session=database,
            user_id=OWNER_ID,
            media_public_id="media-1",
            folder_public_id=foreign.publicId,
        ),
    ):
        assert result.get_http_code() == 404
    # The database refuses it too, whatever the application does.
    with pytest.raises(IntegrityError):
        await database.execute(
            text(
                "INSERT INTO core.user_library_folder_media (user_id, media_id, folder_id) "
                "SELECT 1, 1, id FROM core.user_library_folder"
            )
        )
    await database.rollback()


async def test_migration_moves_the_json_document_to_tables(
    database: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    await _save_media(database)
    await database.execute(
        text(
            'ALTER TABLE core."user" DROP COLUMN library_view, DROP COLUMN library_sort, '
            "DROP COLUMN library_filter, "
            "ADD COLUMN library_organization JSONB NOT NULL DEFAULT '{}'::jsonb"
        )
    )
    # A child can come before its parent, and unsaved or unknown media are left out.
    document = {
        "revision": 4,
        "view": "folders",
        "sort": "recent",
        "filter": "songs",
        "folders": [
            {"id": "acoustic", "name": "Acoustic", "parentId": "live", "color": "#ec167d"},
            {"id": "live", "name": "Live", "parentId": None, "color": None},
        ],
        "locations": {"media-1": "acoustic", "media-2": "live", "gone": "live"},
    }
    shared_ids = {"folders": [{"id": "live", "name": "Other"}], "locations": {"media-1": "live"}}
    for user_id, value in ((OWNER_ID, document), (OTHER_ID, shared_ids)):
        await database.execute(
            text(
                'UPDATE core."user" SET library_organization = CAST(:value AS jsonb) WHERE id = :id'
            ),
            {"value": json.dumps(value), "id": user_id},
        )
    await database.commit()

    monkeypatch.setattr(
        migrations, "MIGRATIONS", [m for m in migrations.MIGRATIONS if m.version in (26, 27)]
    )
    engine = database.bind
    assert isinstance(engine, AsyncEngine)
    await migrations.apply_migrations_async(engine=engine)

    preferences = await database.execute(
        text('SELECT library_view, library_sort, library_filter FROM core."user" ORDER BY id')
    )
    assert [tuple(row) for row in preferences] == [
        ("masonry", "recent", "songs"),
        ("masonry", "default", "all"),
    ]
    owned = await LibraryFolders.get_folders_async(session=database, user_id=OWNER_ID)
    acoustic, live = owned.result()
    assert (acoustic.name, acoustic.color, acoustic.parentPublicId) == (
        "Acoustic",
        "#ec167d",
        live.publicId,
    )
    assert (live.name, live.color, live.parentPublicId) == ("Live", None, None)
    assert await _locations(database) == {1: acoustic.publicId, 2: live.publicId}
    other = await LibraryFolders.get_folders_async(session=database, user_id=OTHER_ID)
    assert [folder.name for folder in other.result()] == ["Other"]
    assert not await database.scalar(
        text(
            "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema = 'core' "
            "AND table_name = 'user' AND column_name = 'library_organization'"
        )
    )


async def test_batch_move_and_dissolve_promote_only_direct_children(database: AsyncSession) -> None:
    await _save_media(database)
    parent = await _create(database, "Parent")
    group = await _create(database, "Group", parent.publicId)
    child = await _create(database, "Child", group.publicId)
    moved = await LibraryFolders.move_selection_async(
        database, OWNER_ID, ["media-1", "media-2", "media-1"], group.publicId
    )
    assert moved.is_ok(), moved.info()
    rejected = await LibraryFolders.move_selection_async(
        database, OWNER_ID, ["media-2", "unknown"], None
    )
    assert rejected.is_not_ok()
    denied = await LibraryFolders.delete_folder_async(
        database, OTHER_ID, group.publicId, dissolve=True
    )
    assert denied.is_not_ok()
    assert await _locations(database) == {1: group.publicId, 2: group.publicId}
    released = await LibraryFolders.delete_folder_async(
        database, OWNER_ID, group.publicId, dissolve=True
    )
    assert released.is_ok(), released.info()
    assert await _locations(database) == {1: parent.publicId, 2: parent.publicId}
    folders = await LibraryFolders.get_folders_async(database, OWNER_ID)
    assert folders.is_ok()
    assert {f.publicId: f.parentPublicId for f in folders.result()} == {
        parent.publicId: None,
        child.publicId: parent.publicId,
    }
    released = await LibraryFolders.delete_folder_async(
        database, OWNER_ID, parent.publicId, dissolve=True
    )
    assert released.is_ok()
    assert await _locations(database) == {}
    restored = await LibraryFolders.move_selection_async(
        database, OWNER_ID, ["media-1", "media-2"], child.publicId
    )
    assert restored.is_ok(), restored.info()


async def test_folder_link_checks_friendship_and_revocation(database: AsyncSession) -> None:
    await _save_media(database)
    parent = await _create(database, "Parent")
    child = await _create(database, "Child", parent.publicId)
    outside = await _create(database, "Other")
    for media, folder in [("media-1", child), ("media-2", outside)]:
        moved = await LibraryFolders.move_media_async(database, OWNER_ID, media, folder.publicId)
        assert moved.is_ok()
    denied = await LibraryFolders.set_link_async(database, OTHER_ID, parent.publicId, True)
    assert denied.is_not_ok()
    created = await LibraryFolders.set_link_async(database, OWNER_ID, parent.publicId, True)
    assert created.is_ok(), created.info()
    token = created.result().token
    assert token
    ids = await LibraryFolderAccess.shared_contents_async(database, token, OWNER_ID)
    assert ids.is_ok() and set(ids.result()) == {"media-1"}
    assert (await LibraryFolders.shared_async(database, OTHER_ID, token)).get_http_code() == 404
    await database.execute(
        insert(shared_metadata.tables["core.friend_status_enum"]), dict(key=2, value="Accepted")
    )
    await database.execute(
        insert(shared_metadata.tables["core.user_friend"]),
        [dict(user_id=a, friend_user_id=b, status_key=2) for a, b in [(1, 2), (2, 1)]],
    )
    await database.commit()
    shared = await LibraryFolders.shared_async(database, OTHER_ID, token)
    assert shared.is_ok(), shared.info()
    assert shared.result().name == "Parent"
    revoked = await LibraryFolders.set_link_async(database, OWNER_ID, parent.publicId, False)
    assert revoked.is_ok()
    assert (await LibraryFolders.shared_async(database, OTHER_ID, token)).get_http_code() == 404
    renewed = await LibraryFolders.set_link_async(database, OWNER_ID, parent.publicId, True)
    assert renewed.is_ok() and renewed.result().token != token
