import {
    subscribeToBrowserBackground,
    subscribeToBrowserResume,
} from "@rockit/platform-browser/sync/browserSyncLifecycle";
import { IndexedDbSyncStorage } from "@rockit/platform-browser/sync/indexedDbSyncStorage";
import type { SyncStorage } from "@rockit/shared/models/interfaces/syncEngine";
import type { SyncAdapters } from "@rockit/ui/headless/sync";

/** The PWA keeps synced data in IndexedDB, one database per account. */
export function createSyncStorage(userPublicId: string): SyncStorage {
    return IndexedDbSyncStorage.forUser(userPublicId);
}

/** The PWA's side of the sync engine; the browser sends the session cookie. */
export const mobileSyncAdapters: SyncAdapters = {
    createStorage: createSyncStorage,
    subscribeToResume: subscribeToBrowserResume,
    subscribeToBackground: subscribeToBrowserBackground,
};
