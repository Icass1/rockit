import type { TQueueMedia } from "@/models/types/media";

/**
 * One item of a queue built on the device: a song or video, or the section of
 * one between two bookmarks. Times are milliseconds from the media's start;
 * null means its start or end.
 */
export interface SyncQueueEntry {
    media: TQueueMedia;
    startTimeMs: number | null;
    endTimeMs: number | null;
    bookmarkName: string | null;
}
