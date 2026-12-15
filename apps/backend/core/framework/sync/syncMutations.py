"""Run the named mutations clients send; features register them with ``sync_mutation``."""

from typing import Any

from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from core.access.syncAccess import SyncAccess
from core.framework.sync.syncRegistry import SyncRegistry
from logger import getLogger
from result import Result, ResultCode

logger = getLogger(__name__)


class SyncMutations:
    @staticmethod
    async def run_async(
        session: AsyncSession, user_id: int, mutation_id: str, name: str, args: dict[str, Any]
    ) -> Result[bool]:
        """Validate and run a mutation once; a non-OK result means it was rejected.

        The id is claimed in the mutation's own transaction, so a client resending
        an accepted mutation gets OK without running it twice.
        """
        claimed = await SyncAccess.claim_mutation_async(
            session=session, mutation_id=mutation_id, user_id=user_id
        )
        if claimed.is_not_ok():
            logger.error(f"Could not record sync mutation {name}. {claimed.info()}")
            return Result[bool].from_result(claimed)
        if not claimed.result():
            logger.info(f"Sync mutation {name} already applied; not running it again")
            return Result[bool].ok(True)
        mutation = SyncRegistry.mutation(name=name)
        if mutation is None:
            logger.warning(f"Unknown sync mutation {name}")
            return Result(code=ResultCode.NOT_IMPLEMENTED, message="SYNC_UNKNOWN_MUTATION")
        try:
            parsed = mutation.args_model.model_validate(args)
        except ValidationError as e:
            logger.warning(f"Invalid arguments for sync mutation {name}. ({e})")
            return Result(code=ResultCode.VALIDATION_ERROR, message="SYNC_INVALID_ARGUMENTS")
        return await mutation.handler(session, user_id, parsed)
