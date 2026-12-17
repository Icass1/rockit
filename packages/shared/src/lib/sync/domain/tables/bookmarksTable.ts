import { SyncBookmarkRowSchema, type SyncBookmarkRow } from "@/dto";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";
import { defineSyncTable } from "@/lib/sync/engine/syncDefinitions";

/**
 * The user's bookmarks, keyed by the bookmark's public id. Queues read them to
 * split media into sections. A bookmark points at its media without pulling
 * the media's row: only media that is already on the device is queued.
 */
export const bookmarksTable = defineSyncTable<SyncBookmarkRow>({
    name: SYNC_TABLES.bookmarks,
    schema: SyncBookmarkRowSchema,
    indexes: { byMedia: (row) => row.mediaPublicId },
});
