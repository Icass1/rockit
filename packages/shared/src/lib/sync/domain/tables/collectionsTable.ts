import { SyncCollectionRowSchema, type SyncCollectionRow } from "@/dto";
import { syncMediaRef } from "@/lib/sync/domain/tables/syncRowRefs";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";
import { defineSyncTable } from "@/lib/sync/engine/syncDefinitions";

/** Albums and playlists, each with its ordered entries. */
export const collectionsTable = defineSyncTable<SyncCollectionRow>({
    name: SYNC_TABLES.collections,
    schema: SyncCollectionRowSchema,
    references: (row) =>
        row.entries.flatMap((entry) =>
            syncMediaRef(entry.type, entry.publicId)
        ),
    indexes: {
        // Entries live inside their collection's row, so the row itself lists
        // a collection's entries; this files collections under each entry.
        byEntry: (row) => row.entries.map((entry) => entry.publicId),
    },
});
