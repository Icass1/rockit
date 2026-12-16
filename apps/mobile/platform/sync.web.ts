import { IndexedDbSyncStorage } from "@rockit/platform-browser/sync/indexedDbSyncStorage";
import type { SyncStorage } from "@rockit/shared/models/interfaces/syncEngine";

/** The PWA keeps synced data in IndexedDB, one database per account. */
export function createSyncStorage(userPublicId: string): SyncStorage {
    return IndexedDbSyncStorage.forUser(userPublicId);
}
