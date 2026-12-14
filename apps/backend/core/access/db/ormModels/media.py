from typing import TYPE_CHECKING

from sqlalchemy import Boolean, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from core.access.db.base import CoreBase
from core.access.db.ormModels.declarativeMixin import (
    TableAutoincrementId,
    TableDateAdded,
    TableDateUpdated,
    TablePublicId,
)

if TYPE_CHECKING:
    from core.access.db.ormEnums.mediaTypeEnum import MediaTypeEnumRow
    from core.access.db.ormModels.provider import ProviderRow
    from core.access.db.ormModels.user_library_media import UserLibraryMediaRow
    from core.access.db.ormModels.user_queue import UserQueueRow


class CoreMediaRow(CoreBase, TableAutoincrementId, TablePublicId, TableDateUpdated, TableDateAdded):
    __tablename__ = "media"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    reviewed_genre: Mapped[str | None] = mapped_column(String(2000), nullable=True)
    # Link to the media on its source, fixed when the provider creates it.
    provider_url: Mapped[str] = mapped_column(String, nullable=False, server_default="")

    is_explicit: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    explicit_source: Mapped[str | None] = mapped_column(String(128), nullable=True)
    explicit_manual: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, server_default="false"
    )

    provider_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.provider.id"), nullable=False
    )
    media_type_key: Mapped[int] = mapped_column(
        Integer, ForeignKey("core.media_type_enum.key"), nullable=False
    )

    provider: Mapped["ProviderRow"] = relationship(
        "ProviderRow", back_populates="medias", uselist=False
    )
    media_type: Mapped[list["MediaTypeEnumRow"]] = relationship(
        "MediaTypeEnumRow", back_populates="media"
    )
    user_library_medias: Mapped[list["UserLibraryMediaRow"]] = relationship(
        "UserLibraryMediaRow", back_populates="media"
    )
    user_queues: Mapped[list["UserQueueRow"]] = relationship(
        "UserQueueRow", back_populates="media", foreign_keys="UserQueueRow.media_id"
    )

    def __init__(
        self,
        provider_id: int,
        media_type_key: int,
        public_id: str | None = None,
        reviewed_genre: str | None = None,
        provider_url: str = "",
        is_explicit: bool | None = None,
        explicit_source: str | None = None,
        explicit_manual: bool = False,
        id: int | None = None,
    ) -> None:
        kwargs: dict[str, None | bool | int | str] = {}
        kwargs["provider_id"] = provider_id
        kwargs["media_type_key"] = media_type_key
        if public_id is not None:
            kwargs["public_id"] = public_id
        kwargs["reviewed_genre"] = reviewed_genre
        kwargs["provider_url"] = provider_url
        kwargs["is_explicit"] = is_explicit
        kwargs["explicit_source"] = explicit_source
        kwargs["explicit_manual"] = explicit_manual
        if id is not None:
            kwargs["id"] = id
        for k, v in kwargs.items():
            setattr(self, k, v)
