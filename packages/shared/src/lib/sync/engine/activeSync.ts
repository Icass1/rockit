import type { RemoteQueryClient } from "@/lib/sync/engine/remoteQuery";
import type { SyncClient } from "@/lib/sync/engine/syncClient";

/** The signed-in account's sync client and remote-query cache. */
export interface ActiveSync {
    client: SyncClient;
    remote: RemoteQueryClient;
}

let active: ActiveSync | null = null;
const listeners = new Set<(sync: ActiveSync | null) => void>();

function publish(): void {
    for (const listener of listeners) listener(active);
}

/**
 * Make ``sync`` the account that code outside React reads, such as the queue
 * manager building a queue from the device's copy. Returns a function that
 * clears it again, unless another account has replaced it meanwhile.
 */
export function setActiveSync(sync: ActiveSync): () => void {
    active = sync;
    publish();
    return () => {
        if (active !== sync) return;
        active = null;
        publish();
    };
}

/** The signed-in account's sync, or null while there is none. */
export function getActiveSync(): ActiveSync | null {
    return active;
}

/** Call ``listener`` now and whenever the signed-in account's sync changes. */
export function subscribeActiveSync(
    listener: (sync: ActiveSync | null) => void
): () => void {
    listeners.add(listener);
    listener(active);
    return () => {
        listeners.delete(listener);
    };
}
