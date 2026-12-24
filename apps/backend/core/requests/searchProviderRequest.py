from pydantic import BaseModel, Field

from core.enums.mediaTypeEnum import MediaTypeName


class SearchProviderRequest(BaseModel):
    query: str = Field(min_length=2, max_length=200)
    providerId: str
    limit: int = Field(default=15, ge=15, le=100)
    mediaType: MediaTypeName | None = None
