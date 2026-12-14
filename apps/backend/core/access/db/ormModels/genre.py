from sqlalchemy import String
from sqlalchemy.orm import Mapped, mapped_column

from core.access.db.base import CoreBase
from core.access.db.ormModels.declarativeMixin import TableAutoincrementId


class CoreGenreRow(CoreBase, TableAutoincrementId):
    __tablename__ = "genre"
    __table_args__ = ({"schema": "core", "extend_existing": True},)

    name: Mapped[str] = mapped_column(String, nullable=False, unique=True)

    def __init__(self, name: str, id: int | None = None) -> None:
        kwargs: dict[str, None | int | str] = {}
        kwargs["name"] = name
        if id is not None:
            kwargs["id"] = id
        for k, v in kwargs.items():
            setattr(self, k, v)
