from core.models.queueTimeBounds import QueueTimeBounds


class QueueItem(QueueTimeBounds):
    mediaPublicId: str
    listPublicId: str | None = None
    queueMediaId: int
    randomIndex: int
    sortedIndex: int
