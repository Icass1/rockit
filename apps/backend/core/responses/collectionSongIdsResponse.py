from pydantic import BaseModel


class CollectionSongIdsResponse(BaseModel):
    songIds: list[str]
