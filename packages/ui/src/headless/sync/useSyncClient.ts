import { useCallback, useContext, useSyncExternalStore } from "react";
import type { SyncClient } from "@rockit/shared/lib/sync/engine/syncClient";
import type { SyncStatus } from "@rockit/shared/models/interfaces/syncEngine";
import type { RockitSyncViewer } from "@rockit/shared/models/types/syncMutations";
import { SyncClientContext, SyncViewerContext } from "./syncContext";

/** The signed-in user the sync client runs for. */
export function useViewer(): RockitSyncViewer {
    const viewer = useContext(SyncViewerContext);
    if (!viewer) throw new Error("useViewer outside SyncProvider");
    return viewer;
}

/** The signed-in user's sync client, for mutations and status. */
export function useSyncClient(): SyncClient {
    const client = useContext(SyncClientContext);
    if (!client) throw new Error("useSyncClient outside SyncProvider");
    return client;
}

/** What ``useSyncAtom`` needs of an atom, such as ``client.status``. */
export interface SyncReadableAtom<T> {
    get(): T;
    listen(listener: () => void): () => void;
}

/** The current value of one of the client's atoms. */
export function useSyncAtom<T>(store: SyncReadableAtom<T>): T {
    const subscribe = useCallback(
        (onChange: () => void) => store.listen(onChange),
        [store]
    );
    const snapshot = useCallback(() => store.get(), [store]);
    return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/** Connection phase, first-sync progress and pending mutations. */
export function useSyncStatus(): SyncStatus {
    return useSyncAtom(useSyncClient().status);
}

/**
 * Wipes the signed-in account from this device: stops the client, clears its
 * storage namespace and every cache registered with ``onReset``. Call it on
 * sign-out before ending the session with the server.
 */
export function useSyncSignOut(): () => Promise<void> {
    const client = useSyncClient();
    return useCallback(() => client.reset(), [client]);
}
