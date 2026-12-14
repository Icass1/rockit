from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock

import pytest
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.migrations import MIGRATIONS
from core.access.db.ormModels.user import UserRow
from core.access.userAccess import UserAccess
from core.requests.updateLoudnessNormalizationRequest import (
    UpdateLoudnessNormalizationRequest,
)
from core.responses.sessionResponse import SessionResponse


@pytest.mark.parametrize("enabled", [True, False])
async def test_preference_is_saved_for_requested_user(enabled: bool) -> None:
    user = SimpleNamespace(normalize_loudness=not enabled)
    session = AsyncMock(spec=AsyncSession)
    session.get.return_value = user
    result = await UserAccess.update_user_loudness_normalization_async(
        session=cast(AsyncSession, session), user_id=7, enabled=enabled
    )
    assert result.is_ok(), result.info()
    assert user.normalize_loudness is enabled
    session.get.assert_awaited_once_with(entity=UserRow, ident=7)
    session.commit.assert_awaited_once()


async def test_missing_user_does_not_commit() -> None:
    session = AsyncMock(spec=AsyncSession)
    session.get.return_value = None
    result = await UserAccess.update_user_loudness_normalization_async(
        session=cast(AsyncSession, session), user_id=7, enabled=False
    )
    assert result.is_not_ok()
    session.commit.assert_not_awaited()


@pytest.mark.parametrize("enabled", ["false", 0, None])
def test_preference_requires_boolean(enabled: object) -> None:
    with pytest.raises(ValidationError):
        UpdateLoudnessNormalizationRequest.model_validate(obj={"enabled": enabled})


def test_existing_users_and_sessions_default_to_normalized_playback() -> None:
    migration = next(
        m for m in MIGRATIONS if m.name == "add_user_loudness_normalization_preference"
    )
    assert any("DEFAULT TRUE" in statement for statement in migration.statements)
    assert UserRow.__table__.c.normalize_loudness.server_default is not None
    assert "normalizeLoudness" in SessionResponse.model_fields
    assert SessionResponse.model_fields["normalizeLoudness"].default is True
