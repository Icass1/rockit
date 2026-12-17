import type { RemoteQueryClient } from "@/lib/sync/engine/remoteQuery";
import type { SyncClient } from "@/lib/sync/engine/syncClient";

/** The signed-in account's sync client and remote-query cache. */
export interface ActiveSync {
    client: SyncClient;
    remote: RemoteQueryClient;
}

let active: ActiveSync | null = null;

/**
 * Make ``sync`` the account that code outside React reads, such as the queue
 * manager building a queue from the device's copy. Returns a function that
 * clears it again, unless another account has replaced it meanwhile.
 */
export function setActiveSync(sync: ActiveSync): () => void {
    active = sync;
    return () => {
        if (active === sync) active = null;
    };
}

/** The signed-in account's sync, or null while there is none. */
export function getActiveSync(): ActiveSync | null {
    return active;
}
