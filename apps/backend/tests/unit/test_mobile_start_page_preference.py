from types import SimpleNamespace
from typing import cast
from unittest.mock import AsyncMock

import pytest
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.migrations import MIGRATIONS
from core.access.db.ormModels.user import UserRow
from core.access.userAccess import UserAccess
from core.requests.updateMobileStartPageRequest import UpdateMobileStartPageRequest
from core.responses.sessionResponse import SessionResponse
from core.responses.userSettingsResponse import UserSettingsResponse


@pytest.mark.parametrize("start_in_library", [True, False])
async def test_preference_is_saved_for_requested_user(start_in_library: bool) -> None:
    user = SimpleNamespace(mobile_start_in_library=not start_in_library)
    session = AsyncMock(spec=AsyncSession)
    session.get.return_value = user
    result = await UserAccess.update_user_mobile_start_page_async(
        session=cast(AsyncSession, session), user_id=7, start_in_library=start_in_library
    )
    assert result.is_ok(), result.info()
    assert user.mobile_start_in_library is start_in_library
    session.get.assert_awaited_once_with(entity=UserRow, ident=7)
    session.commit.assert_awaited_once()


async def test_missing_user_does_not_commit() -> None:
    session = AsyncMock(spec=AsyncSession)
    session.get.return_value = None
    result = await UserAccess.update_user_mobile_start_page_async(
        session=cast(AsyncSession, session), user_id=7, start_in_library=True
    )
    assert result.is_not_ok()
    session.commit.assert_not_awaited()


@pytest.mark.parametrize("start_in_library", ["true", 1, None])
def test_preference_requires_boolean(start_in_library: object) -> None:
    with pytest.raises(ValidationError):
        UpdateMobileStartPageRequest.model_validate(obj={"startInLibrary": start_in_library})


def test_existing_users_and_sessions_keep_home_as_start_page() -> None:
    migration = next(m for m in MIGRATIONS if m.name == "add_user_mobile_start_page_preference")
    assert any("DEFAULT FALSE" in statement for statement in migration.statements)
    assert UserRow.__table__.c.mobile_start_in_library.server_default is not None
    for model in (SessionResponse, UserSettingsResponse):
        assert model.model_fields["mobileStartInLibrary"].default is False
