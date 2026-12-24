from sqlalchemy import ForeignKeyConstraint, Index, Integer, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase
from core.access.db.ormModels.declarativeMixin import (
    TableAutoincrementId,
    TableDateAdded,
    TableDateUpdated,
)


class UserLibraryFolderMediaRow(CoreBase, TableAutoincrementId, TableDateUpdated, TableDateAdded):
    """The folder holding a library media. Media without a row are at the top level."""

    __tablename__ = "user_library_folder_media"
    __table_args__ = (
        UniqueConstraint("user_id", "media_id", name="uq_user_library_folder_media"),
        # Removing the media from the library also takes it out of its folder.
        ForeignKeyConstraint(
            ["user_id", "media_id"],
            ["core.user_library_media.user_id", "core.user_library_media.media_id"],
            name="fk_user_library_folder_media_library",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["folder_id", "user_id"],
            ["core.user_library_folder.id", "core.user_library_folder.user_id"],
            name="fk_user_library_folder_media_folder",
        ),
        Index("ix_user_library_folder_media_folder", "folder_id"),
        {"schema": "core", "extend_existing": True},
    )

    user_id: Mapped[int] = mapped_column(Integer, nullable=False)
    media_id: Mapped[int] = mapped_column(Integer, nullable=False)
    folder_id: Mapped[int] = mapped_column(Integer, nullable=False)

    def __init__(self, user_id: int, media_id: int, folder_id: int, id: int | None = None) -> None:
        kwargs: dict[str, None | int] = {}
        kwargs["user_id"] = user_id
        kwargs["media_id"] = media_id
        kwargs["folder_id"] = folder_id
        if id is not None:
            kwargs["id"] = id
        for k, v in kwargs.items():
            setattr(self, k, v)
