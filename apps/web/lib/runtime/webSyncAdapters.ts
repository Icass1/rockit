import { BACKEND_URL } from "@/environment";
import {
    subscribeToBrowserBackground,
    subscribeToBrowserResume,
} from "@rockit/platform-browser/sync/browserSyncLifecycle";
import { IndexedDbSyncStorage } from "@rockit/platform-browser/sync/indexedDbSyncStorage";
import type { SyncAdapters } from "@rockit/ui/headless/sync";
import { createSyncDebugLogger } from "@/lib/runtime/syncDebugLogger";

/** ``ws(s)://<backend>/sync/v1`` */
export const WEB_SYNC_URL = `${BACKEND_URL.replace(/^http/, "ws")}/sync/v1`;

/** Storage already being read for an account whose client does not exist yet. */
const preloaded = new Map<string, IndexedDbSyncStorage>();

/** Start reading an account's copy before React creates its sync client. */
export function preloadSyncStorage(userPublicId: string): void {
    const storage = IndexedDbSyncStorage.forUser(userPublicId);
    storage.preload();
    preloaded.set(userPublicId, storage);
}

/** The browser's side of the sync engine: one IndexedDB database per account. */
export const webSyncAdapters: SyncAdapters = {
    createStorage: (userPublicId) => {
        const storage =
            preloaded.get(userPublicId) ??
            IndexedDbSyncStorage.forUser(userPublicId);
        preloaded.delete(userPublicId);
        return storage;
    },
    subscribeToResume: subscribeToBrowserResume,
    subscribeToBackground: subscribeToBrowserBackground,
    logger: createSyncDebugLogger(),
};
