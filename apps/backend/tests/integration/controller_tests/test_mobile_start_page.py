"""The mobile start page preference is saved for the authenticated user."""

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from app.main import app
from core.framework.user.user import User
from result import Result, ResultCode
from tests.direct_harness import DirectEndpointHarness
from tests.fakes import RecordingSession


@pytest.mark.parametrize("start_in_library", [True, False])
def test_preference_is_saved_for_the_authenticated_user(
    monkeypatch: pytest.MonkeyPatch, start_in_library: bool
) -> None:
    update = AsyncMock(return_value=Result(code=ResultCode.OK, message="OK", result=True))
    monkeypatch.setattr(User, "update_mobile_start_page_async", update)
    harness = DirectEndpointHarness(app, RecordingSession())
    harness.user = SimpleNamespace(id=7)

    response = harness.post("/user/mobile-start-page", json={"startInLibrary": start_in_library})

    assert response.status_code == 200
    assert update.await_args is not None
    assert update.await_args.kwargs["user_id"] == 7
    assert update.await_args.kwargs["start_in_library"] is start_in_library


def test_failed_save_returns_an_error(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        User,
        "update_mobile_start_page_async",
        AsyncMock(return_value=Result(code=ResultCode.GENERAL_ERROR, message="Cannot save")),
    )
    response = DirectEndpointHarness(app, RecordingSession()).post(
        "/user/mobile-start-page", json={"startInLibrary": True}
    )
    assert response.status_code == 500
    assert response.json()["detail"] == "Cannot save"


@pytest.mark.parametrize("payload", [{}, {"startInLibrary": "true"}, {"startInLibrary": 1}])
def test_preference_requires_a_boolean(
    monkeypatch: pytest.MonkeyPatch, payload: dict[str, object]
) -> None:
    update = AsyncMock()
    monkeypatch.setattr(User, "update_mobile_start_page_async", update)
    response = DirectEndpointHarness(app, RecordingSession()).post(
        "/user/mobile-start-page", json=payload
    )
    assert response.status_code == 422
    update.assert_not_awaited()


def test_preference_requires_authentication() -> None:
    harness = DirectEndpointHarness(app, RecordingSession())
    harness.user = None
    response = harness.post("/user/mobile-start-page", json={"startInLibrary": True})
    assert response.status_code == 401
