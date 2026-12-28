from sqlalchemy import ForeignKey, ForeignKeyConstraint, Index, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase
from core.access.db.ormModels.declarativeMixin import (
    TableAutoincrementId,
    TableDateAdded,
    TableDateUpdated,
    TablePublicId,
)


class UserLibraryFolderRow(
    CoreBase, TableAutoincrementId, TablePublicId, TableDateUpdated, TableDateAdded
):
    """A folder of one user's library. Folders without a parent are at the top level."""

    __tablename__ = "user_library_folder"
    __table_args__ = (
        # Target of the composite keys that keep a folder's contents with its owner.
        UniqueConstraint("id", "user_id", name="uq_user_library_folder_owner"),
        ForeignKeyConstraint(
            ["parent_id", "user_id"],
            ["core.user_library_folder.id", "core.user_library_folder.user_id"],
            name="fk_user_library_folder_parent",
        ),
        Index("ix_user_library_folder_user", "user_id"),
        Index("ix_user_library_folder_parent", "parent_id"),
        {"schema": "core", "extend_existing": True},
    )

    user_id: Mapped[int] = mapped_column(Integer, ForeignKey("core.user.id"), nullable=False)
    parent_id: Mapped[int | None] = mapped_column(Integer, nullable=True)
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    color: Mapped[str | None] = mapped_column(String(40), nullable=True)

    share_token: Mapped[str | None] = mapped_column(String(48), nullable=True, unique=True)

    def __init__(
        self,
        user_id: int,
        name: str,
        public_id: str | None = None,
        parent_id: int | None = None,
        color: str | None = None,
        share_token: str | None = None,
        id: int | None = None,
    ) -> None:
        kwargs: dict[str, None | int | str] = {}
        kwargs["user_id"] = user_id
        kwargs["name"] = name
        if public_id is not None:
            kwargs["public_id"] = public_id
        kwargs["parent_id"] = parent_id
        kwargs["color"] = color
        kwargs["share_token"] = share_token
        if id is not None:
            kwargs["id"] = id
        for k, v in kwargs.items():
            setattr(self, k, v)
