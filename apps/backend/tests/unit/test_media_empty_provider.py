"""Missing core summaries are unavailable metadata, independent of provider state."""

from typing import cast
from unittest.mock import AsyncMock

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from core.framework import providers
from core.framework.media.catalog import Catalog, CatalogResponse
from core.framework.media.media import Media
from result import Result, ResultCode


async def test_missing_core_summary_is_not_found_without_a_provider_lookup(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        Catalog,
        "summaries_async",
        AsyncMock(return_value=Result[dict[str, CatalogResponse]].ok({})),
    )
    provider = AsyncMock()
    monkeypatch.setattr(providers, "find_media_provider", provider)
    response = await Media.get_media_async(
        session=cast(AsyncSession, object()), public_id="missing"
    )
    assert response.code() == ResultCode.NOT_FOUND
    provider.assert_not_called()
