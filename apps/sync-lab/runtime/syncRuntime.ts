import { BACKEND_URL } from "@/environment";
import { LabHttp } from "@/runtime/labHttp";
import { IndexedDbSyncStorage } from "@rockit/platform-browser/sync/indexedDbSyncStorage";
import type { SyncAdapters } from "@rockit/ui/headless/sync";
import type { RockitSyncViewer } from "@/models/types/syncMutations";
import type { SyncClient } from "@/lib/sync/syncClient";

const USER_KEY = "rockit-sync-lab:user";
const USERNAME_KEY = "rockit-sync-lab:username";

export function syncUrl(): string {
    return `${BACKEND_URL.replace(/^http/, "ws")}/sync/v1`;
}

/** The signed-in user; sessions from before the name was stored show "You". */
export function currentViewer(): RockitSyncViewer | null {
    const publicId = window.localStorage.getItem(USER_KEY);
    if (!publicId) return null;
    const username = window.localStorage.getItem(USERNAME_KEY) ?? "You";
    return { publicId, username };
}

export function rememberUser(viewer: RockitSyncViewer): void {
    window.localStorage.setItem(USER_KEY, viewer.publicId);
    window.localStorage.setItem(USERNAME_KEY, viewer.username);
}

/** The browser's side of the sync engine. */
export const browserSyncAdapters: SyncAdapters = {
    // One database per account, so accounts never see each other's data.
    createStorage: (publicId) =>
        new IndexedDbSyncStorage(`rockit-sync-${publicId}`),
    subscribeToResume: (listener) => {
        const onVisible = () => {
            if (document.visibilityState === "visible") listener();
        };
        window.addEventListener("online", listener);
        document.addEventListener("visibilitychange", onVisible);
        return () => {
            window.removeEventListener("online", listener);
            document.removeEventListener("visibilitychange", onVisible);
        };
    },
};

/** Sign out and delete this device's copy of the account's data. */
export async function signOut(client: SyncClient | null): Promise<void> {
    window.localStorage.removeItem(USER_KEY);
    window.localStorage.removeItem(USERNAME_KEY);
    await Promise.all([client?.reset(), LabHttp.logoutUser()]);
}
