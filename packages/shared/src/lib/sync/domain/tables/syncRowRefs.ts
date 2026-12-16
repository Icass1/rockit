import type { MediaTypeName } from "@/dto";
import type { SyncRowRef } from "@/models/interfaces/syncEngine";
import { syncTableOf } from "@/lib/sync/domain/tables/syncTableNames";

/** The reference to the row of a media, or none for types no table holds. */
export function syncMediaRef(type: MediaTypeName, key: string): SyncRowRef[] {
    const table = syncTableOf(type);
    return table ? [{ table, key }] : [];
}
