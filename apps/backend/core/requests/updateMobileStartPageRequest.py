from pydantic import BaseModel, StrictBool


class UpdateMobileStartPageRequest(BaseModel):
    startInLibrary: StrictBool
