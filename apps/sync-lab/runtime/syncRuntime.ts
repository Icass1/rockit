import { BACKEND_URL } from "@/environment";
import { LabHttp } from "@/runtime/labHttp";
import { IndexedDbSyncStorage } from "@rockit/platform-browser/sync/indexedDbSyncStorage";
import type { RockitSyncViewer } from "@/models/types/syncMutations";
import {
    ROCKIT_SYNC_SCHEMA_VERSION,
    ROCKIT_SYNC_TABLES,
    rockitSyncMutations,
} from "@/lib/sync/rockitSync";
import { SyncClient } from "@/lib/sync/syncClient";

const USER_KEY = "rockit-sync-lab:user";
const USERNAME_KEY = "rockit-sync-lab:username";

let client: SyncClient | null = null;
let clientUser: string | null = null;

function syncUrl(): string {
    return `${BACKEND_URL.replace(/^http/, "ws")}/sync/v1`;
}

export function currentUser(): string | null {
    return window.localStorage.getItem(USER_KEY);
}

/** The signed-in user; sessions from before the name was stored show "You". */
export function currentViewer(): RockitSyncViewer | null {
    const publicId = currentUser();
    if (!publicId) return null;
    const username = window.localStorage.getItem(USERNAME_KEY) ?? "You";
    return { publicId, username };
}

export function rememberUser(viewer: RockitSyncViewer): void {
    window.localStorage.setItem(USER_KEY, viewer.publicId);
    window.localStorage.setItem(USERNAME_KEY, viewer.username);
}

function reconnect(): void {
    client?.reconnectNow();
}

/** The signed-in user's sync client, started on first use. */
export function getSyncClient(): SyncClient | null {
    const viewer = currentViewer();
    if (!viewer) return null;
    const user = viewer.publicId;
    if (client && clientUser === user) return client;
    client?.stop();
    clientUser = user;
    client = new SyncClient({
        url: syncUrl(),
        schemaVersion: ROCKIT_SYNC_SCHEMA_VERSION,
        // One database per account, so accounts never see each other's data.
        storage: new IndexedDbSyncStorage(`rockit-sync-${user}`),
        tables: ROCKIT_SYNC_TABLES,
        mutations: rockitSyncMutations(viewer),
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
    window.localStorage.removeItem(USERNAME_KEY);
    await Promise.all([current?.reset(), LabHttp.logoutUser()]);
}
