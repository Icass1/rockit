import type { MediaTypeName } from "@/dto";
import { syncTableOf } from "@/lib/sync/domain/tables/syncTableNames";
import type { SyncRowRef } from "@/lib/sync/engine/syncTypes";

/** The reference to the row of a media, or none for types no table holds. */
export function syncMediaRef(type: MediaTypeName, key: string): SyncRowRef[] {
    const table = syncTableOf(type);
    return table ? [{ table, key }] : [];
}
