import { createSocket } from "@/platform/socket";
import { syncStorageName } from "@rockit/shared/lib/sync/engine/syncStorageName";
import type { SyncStorage } from "@rockit/shared/models/interfaces/syncEngine";
import type { SyncAdapters } from "@rockit/ui/headless/sync";
import { addNetworkStateListener } from "expo-network";
import { openDatabaseAsync } from "expo-sqlite";
import { AppState } from "react-native";
import { SqliteSyncStorage } from "@/lib/storage/sqliteSyncStorage";
import { DeferredSyncSocket } from "@/lib/sync/deferredSyncSocket";

/** One SQLite database per account, so accounts never share data. */
export function createSyncStorage(userPublicId: string): SyncStorage {
    const name = `${syncStorageName(userPublicId)}.db`;
    return new SqliteSyncStorage(async () => {
        const db = await openDatabaseAsync(name);
        await db.execAsync("PRAGMA journal_mode = WAL;");
        return db;
    });
}

/** Calls ``listener`` when the app returns to the foreground or the network comes back. */
function subscribeToResume(listener: () => void): () => void {
    const appState = AppState.addEventListener("change", (state) => {
        if (state === "active") listener();
    });
    let connected: boolean | null = null;
    const network = addNetworkStateListener(({ isConnected }) => {
        const online = isConnected ?? false;
        if (online && connected === false) listener();
        connected = online;
    });
    return () => {
        appState.remove();
        network.remove();
    };
}

/** Calls ``listener`` when the app leaves the foreground, before Android may suspend it. */
function subscribeToBackground(listener: () => void): () => void {
    const subscription = AppState.addEventListener("change", (state) => {
        if (state === "background") listener();
    });
    return () => subscription.remove();
}

/**
 * The APK's side of the sync engine. Its WebSocket carries the session cookie
 * itself, because native cookie storage is separate from the system's jar.
 */
export const mobileSyncAdapters: SyncAdapters = {
    createStorage: createSyncStorage,
    createSocket: (url) => new DeferredSyncSocket(() => createSocket(url)),
    subscribeToResume,
    subscribeToBackground,
};
