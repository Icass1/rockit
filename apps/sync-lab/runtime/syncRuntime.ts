import { BACKEND_URL } from "@/environment";
import { LabHttp } from "@/runtime/labHttp";
import { IndexedDbSyncStorage } from "@rockit/platform-browser/sync/indexedDbSyncStorage";
import {
    ROCKIT_SYNC_MUTATIONS,
    ROCKIT_SYNC_SCHEMA_VERSION,
    ROCKIT_SYNC_TABLES,
} from "@/lib/sync/rockitSync";
import { SyncClient } from "@/lib/sync/syncClient";

const USER_KEY = "rockit-sync-lab:user";

let client: SyncClient | null = null;
let clientUser: string | null = null;

function syncUrl(): string {
    return `${BACKEND_URL.replace(/^http/, "ws")}/sync/v1`;
}

export function currentUser(): string | null {
    return window.localStorage.getItem(USER_KEY);
}

export function rememberUser(userPublicId: string): void {
    window.localStorage.setItem(USER_KEY, userPublicId);
}

function reconnect(): void {
    client?.reconnectNow();
}

/** The signed-in user's sync client, started on first use. */
export function getSyncClient(): SyncClient | null {
    const user = currentUser();
    if (!user) return null;
    if (client && clientUser === user) return client;
    client?.stop();
    clientUser = user;
    client = new SyncClient({
        url: syncUrl(),
        schemaVersion: ROCKIT_SYNC_SCHEMA_VERSION,
        // One database per account, so accounts never see each other's data.
        storage: new IndexedDbSyncStorage(`rockit-sync-${user}`),
        tables: ROCKIT_SYNC_TABLES,
        mutations: ROCKIT_SYNC_MUTATIONS,
    });
    window.removeEventListener("online", reconnect);
    window.addEventListener("online", reconnect);
    void client.start();
    return client;
}

/** Sign out and delete this device's copy of the account's data. */
export async function signOut(): Promise<void> {
    const current = client;
    client = null;
    clientUser = null;
    window.localStorage.removeItem(USER_KEY);
    await Promise.all([current?.reset(), LabHttp.logoutUser()]);
}
