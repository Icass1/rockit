from pydantic import BaseModel


class AudioLoudnessResponse(BaseModel):
    """EBU R128 measurement of the song's stored file, for playback normalization.

    Clients derive their gain from these values; a song without them plays unchanged.
    """

    integratedLufs: float
    truePeakDbtp: float
