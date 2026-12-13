from typing import TYPE_CHECKING

from sqlalchemy import Boolean, ForeignKey, Index, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from core.access.db.base import CoreBase

if TYPE_CHECKING:
    from core.access.db.ormModels.image import ImageRow
    from core.access.db.ormModels.media import CoreMediaRow
    from core.access.db.ormModels.playlist_contributor import CorePlaylistContributorRow


class CorePlaylistRow(CoreBase):
    """Core's editable playlist record.

    Playlists created in Rockit have an owner user. Imported playlists keep the
    source owner's display name in owner_name instead.
    """

    __tablename__ = "playlist"
    __table_args__ = (
        Index(
            "ix_core_playlist_name_trgm",
            "name",
            postgresql_using="gin",
            postgresql_ops={"name": "gin_trgm_ops"},
        ),
        {"schema": "core", "extend_existing": True},
    )

    id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.media.id", ondelete="CASCADE"), primary_key=True
    )
    name: Mapped[str] = mapped_column(String, nullable=False)
    description: Mapped[str | None] = mapped_column(String, nullable=True)
    image_id: Mapped[int | None] = mapped_column(
        Integer, ForeignKey("core.image.id"), nullable=True
    )
    owner_id: Mapped[int | None] = mapped_column(Integer, ForeignKey("core.user.id"), nullable=True)
    owner_name: Mapped[str | None] = mapped_column(String, nullable=True)
    is_public: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    media: Mapped["CoreMediaRow"] = relationship("CoreMediaRow", lazy="selectin", uselist=False)
    image: Mapped["ImageRow | None"] = relationship("ImageRow", lazy="selectin", uselist=False)
    contributors: Mapped[list["CorePlaylistContributorRow"]] = relationship(
        "CorePlaylistContributorRow", lazy="selectin", uselist=True
    )

    def __init__(
        self,
        id: int,
        name: str,
        description: str | None = None,
        image_id: int | None = None,
        owner_id: int | None = None,
        owner_name: str | None = None,
        is_public: bool = True,
    ) -> None:
        kwargs: dict[str, None | bool | int | str] = {}
        kwargs["id"] = id
        kwargs["name"] = name
        kwargs["description"] = description
        kwargs["image_id"] = image_id
        kwargs["owner_id"] = owner_id
        kwargs["owner_name"] = owner_name
        kwargs["is_public"] = is_public
        for k, v in kwargs.items():
            setattr(self, k, v)
