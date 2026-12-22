import uuid
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from core.access.db.ormModels.friend.streakBattle import StreakBattleRow
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class StreakBattle:
    @staticmethod
    async def challenge_async(
        session: AsyncSession, challenger_id: int, challenged_id: int
    ) -> Result[dict[str, Any]]:
        if challenger_id == challenged_id:
            return Result(
                code=ResultCode.BAD_REQUEST,
                message="Cannot challenge yourself",
            )
        row = StreakBattleRow(
            public_id=str(uuid.uuid4()),
            challenger_id=challenger_id,
            challenged_id=challenged_id,
        )
        session.add(row)
        await session.flush()
        await session.refresh(row)
        return Result(
            code=ResultCode.OK,
            message="OK",
            result={"publicId": row.public_id},
        )

    @staticmethod
    async def get_streak_for_user_async(session: AsyncSession, user_id: int) -> Result[int]:
        from core.access.statsV2Access import StatsV2Access

        return await StatsV2Access.get_current_streak_async(session=session, user_id=user_id)
