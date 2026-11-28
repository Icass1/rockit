"""Queue insertion preserves server-owned rows and uses bounded database work."""

from importlib import import_module
from typing import cast
from unittest.mock import AsyncMock, Mock

import pytest
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.user import UserRow
from core.access.userQueueAccess import UserQueueAccess
from core.requests.insertQueueItemsRequest import InsertQueueItemsRequest

pytestmark = pytest.mark.unit


@pytest.mark.parametrize("bounded", [False, True])
@pytest.mark.parametrize("total", [4, 100000])
@pytest.mark.parametrize("position, expected", [("TOP", 0), ("NEXT", 3), ("END", None)])
async def test_insert_keeps_existing_rows_and_allocates_server_occurrences(
    bounded: bool,
    total: int,
    position: str,
    expected: int | None,
) -> None:
    owner = UserRow(username="owner", image_id=1)
    owner.current_queue_id = 20
    session = AsyncMock(spec=AsyncSession)
    session.execute.side_effect = [
        Mock(scalar_one_or_none=Mock(return_value=owner)),
        Mock(one=Mock(return_value=(total + 10, total - 1, total - 1))),
        Mock(one_or_none=Mock(return_value=(2, 1))),
        *[Mock() for _ in range(4)],
    ]
    request = InsertQueueItemsRequest.model_validate(
        {
            "mediaPublicIds": ["concert", "concert"],
            "position": position,
            "timeBounds": (
                [{"startTimeMs": 0, "endTimeMs": 10000}, {"startTimeMs": 10000}]
                if bounded
                else None
            ),
        }
    )
    result = await UserQueueAccess.insert_queue_items_async(
        session=cast(AsyncSession, session),
        user_id=7,
        media_ids=[11, 12],
        list_media_id=90,
        position=request.position,
        time_bounds=request.timeBounds,
    )
    assert result.is_ok()
    inserted = session.add_all.call_args.args[0]
    assert [row.queue_id for row in inserted] == [total + 11, total + 12]
    assert [row.media_id for row in inserted] == [11, 12]
    assert [(row.start_time_ms, row.end_time_ms) for row in inserted] == (
        [(0, 10000), (10000, None)] if bounded else [(None, None), (None, None)]
    )
    assert [row.sorted_index for row in inserted] == [
        total if expected is None else expected,
        total + 1 if expected is None else expected + 1,
    ]
    assert all(row.user_id == 7 and row.list_media_id == 90 for row in inserted)
    statements = [str(call.args[0]) for call in session.execute.call_args_list]
    assert len(statements) == 7
    assert all("DELETE" not in statement for statement in statements)
    assert "FOR UPDATE" in statements[0]
    assert all("user_id" in statement for statement in statements[1:])
    session.commit.assert_awaited_once()


async def test_insert_does_not_write_when_owner_disappears() -> None:
    session = AsyncMock(spec=AsyncSession)
    session.execute.return_value = Mock(scalar_one_or_none=Mock(return_value=None))
    result = await UserQueueAccess.insert_queue_items_async(
        session=cast(AsyncSession, session),
        user_id=7,
        media_ids=[11],
        list_media_id=None,
        position="END",
    )
    assert result.is_not_ok()
    session.add_all.assert_not_called()
    session.commit.assert_not_awaited()


@pytest.mark.parametrize(
    "payload",
    [
        {"mediaPublicIds": [], "position": "END"},
        {"mediaPublicIds": ["media"], "position": "INVALID"},
        {"mediaPublicIds": ["media"], "position": "END", "timeBounds": []},
        {
            "mediaPublicIds": ["media"],
            "position": "END",
            "timeBounds": [{"startTimeMs": 2000, "endTimeMs": 1000}],
        },
    ],
)
def test_insert_rejects_empty_or_unknown_operations(payload: dict[str, object]) -> None:
    with pytest.raises(ValidationError):
        InsertQueueItemsRequest.model_validate(payload)


async def test_page_order_can_change_before_the_preference_update_finishes(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from core.access.userAccess import UserAccess
    from core.enums.queueTypeEnum import QueueTypeEnum
    from result import Result, ResultCode

    import_module("core.framework.websocket")
    from core.framework.user.user import User

    owner = UserRow(username="owner", image_id=1)
    owner.queue_type_key = QueueTypeEnum.SORTED.value
    page = AsyncMock(return_value=Result(code=ResultCode.NOT_FOUND, message="Page missing"))
    monkeypatch.setattr(
        UserAccess,
        "get_user_from_id",
        AsyncMock(return_value=Result(code=ResultCode.OK, message="OK", result=owner)),
    )
    monkeypatch.setattr(UserQueueAccess, "get_user_queue_page_async", page)
    session = AsyncMock(spec=AsyncSession)
    result = await User.get_user_queue_async(
        session=cast(AsyncSession, session),
        user_id=7,
        limit=50,
        queue_type_override=QueueTypeEnum.RANDOM,
    )
    assert result.is_not_ok()
    assert page.call_args.kwargs["queue_type"] == QueueTypeEnum.RANDOM
    assert page.call_args.kwargs["limit"] == 50
    assert owner.queue_type_key == QueueTypeEnum.SORTED.value
