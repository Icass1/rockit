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

/** The browser's side of the sync engine: one IndexedDB database per account. */
export const webSyncAdapters: SyncAdapters = {
    createStorage: (userPublicId) => IndexedDbSyncStorage.forUser(userPublicId),
    subscribeToResume: subscribeToBrowserResume,
    subscribeToBackground: subscribeToBrowserBackground,
    logger: createSyncDebugLogger(),
};
