from sqlalchemy.ext.asyncio import AsyncSession

from core.access.libraryOrganizationAccess import LibraryOrganizationAccess
from core.responses.libraryOrganizationResponse import LibraryOrganizationResponse
from result import Result, ResultCode


class LibraryOrganization:
    @staticmethod
    async def get(session: AsyncSession, user_id: int) -> Result[LibraryOrganizationResponse]:
        result = await LibraryOrganizationAccess.get_state(session=session, user_id=user_id)
        if result.is_not_ok():
            return Result[LibraryOrganizationResponse].from_result(result=result)
        return Result[LibraryOrganizationResponse].ok(
            result=LibraryOrganizationResponse.model_validate(result.result())
        )

    @staticmethod
    async def save(
        session: AsyncSession, user_id: int, state: LibraryOrganizationResponse
    ) -> Result[LibraryOrganizationResponse]:
        result = await LibraryOrganizationAccess.lock_user(session=session, user_id=user_id)
        if result.is_not_ok():
            return Result[LibraryOrganizationResponse].from_result(result=result)
        user = result.result()
        current = LibraryOrganizationResponse.model_validate(user.library_organization)
        if current.revision != state.revision:
            return Result(code=ResultCode.ALREADY_EXISTS, message="Library organization changed")
        if state.locations:
            saved = await LibraryOrganizationAccess.get_saved_ids(
                session=session, user_id=user_id, candidates=set(state.locations)
            )
            if saved.is_not_ok():
                return Result[LibraryOrganizationResponse].from_result(result=saved)
            ids = saved.result()
            state.locations = {key: folder for key, folder in state.locations.items() if key in ids}
        state.revision += 1
        user.library_organization = state.model_dump()
        return Result[LibraryOrganizationResponse].ok(result=state)
