import type { SyncTable } from "@/models/interfaces/syncEngine";
import { collectionsTable } from "@/lib/sync/domain/tables/collectionsTable";
import { libraryTable } from "@/lib/sync/domain/tables/libraryTable";
import { likesTable } from "@/lib/sync/domain/tables/likesTable";
import { mediaTable } from "@/lib/sync/domain/tables/mediaTable";

/** Must match ``SCHEMA_VERSION`` in the backend's sync registry. */
export const ROCKIT_SYNC_SCHEMA_VERSION = 2;

/** Every table the client keeps, in the order the engine registers them. */
export const ROCKIT_SYNC_TABLES: SyncTable[] = [
    libraryTable,
    collectionsTable,
    mediaTable,
    likesTable,
];
