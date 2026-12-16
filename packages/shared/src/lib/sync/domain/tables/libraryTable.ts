import { SyncLibraryRowSchema, type SyncLibraryRow } from "@/dto";
import { syncMediaRef } from "@/lib/sync/domain/tables/syncRowRefs";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";
import { defineSyncTable } from "@/lib/sync/engine/syncDefinitions";

/** What the user saved: one row per library item, pointing at its media. */
export const libraryTable = defineSyncTable<SyncLibraryRow>({
    name: SYNC_TABLES.library,
    schema: SyncLibraryRowSchema,
    references: (row) => syncMediaRef(row.type, row.publicId),
    indexes: { byType: (row) => row.type },
});
