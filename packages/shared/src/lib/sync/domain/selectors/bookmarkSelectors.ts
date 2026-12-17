import type { BookmarkResponse, SyncBookmarkRow } from "@/dto";
import type { SyncReader } from "@/models/interfaces/syncEngine";
import {
    SYNC_INDEXES,
    SYNC_TABLES,
} from "@/lib/sync/domain/tables/syncTableNames";

/**
 * A media's bookmarks in time order, in the shape the bookmark views use.
 * Reads that media's bookmark rows only, so others do not re-run it.
 */
export function selectMediaBookmarks(
    reader: SyncReader,
    mediaPublicId: string
): BookmarkResponse[] {
    return reader
        .index(SYNC_INDEXES.bookmarksByMedia, mediaPublicId)
        .map((key) => reader.get<SyncBookmarkRow>(SYNC_TABLES.bookmarks, key))
        .filter((row): row is SyncBookmarkRow => row !== undefined)
        .sort((a, b) => a.timestamp - b.timestamp)
        .map((row): BookmarkResponse => ({
            publicId: row.publicId,
            mediaPublicId: row.mediaPublicId,
            timestamp: row.timestamp,
            description: row.description,
            mode: row.mode,
            dateAdded: row.addedAt,
            dateUpdated: row.addedAt,
        }));
}
