from pydantic import BaseModel, StrictBool


class UpdateLoudnessNormalizationRequest(BaseModel):
    enabled: StrictBool
