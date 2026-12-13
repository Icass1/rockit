import { getMediaDuration, type TQueueMedia } from "@/models/types/media";

// A single entry in the play queue: the resolved playable media plus the ids
// used to address/order it. Shared between web and mobile queue managers.
export interface QueueMediaItem {
    queueMediaId: number;
    listPublicId: string | null;
    media: TQueueMedia;
    bookmarkName?: string | null;
    startTimeMs?: number | null;
    endTimeMs?: number | null;
    sortedIndex?: number;
    randomIndex?: number;
}

// Backwards-compatible alias for existing web imports of `QueueItem` from
// `@/models/interfaces/queue`. Not re-exported through the package barrel to
// avoid colliding with the DTO `QueueItem`.
export type QueueItem = QueueMediaItem;

/** Duration of the playable portion of a queue entry, in seconds. */
export function getQueueItemDuration(item: QueueMediaItem): number | undefined {
    const duration = getMediaDuration(item.media);
    const end = item.endTimeMs == null ? duration : item.endTimeMs / 1000;
    if (end == null) return undefined;
    return Math.max(0, end - (item.startTimeMs ?? 0) / 1000);
}
