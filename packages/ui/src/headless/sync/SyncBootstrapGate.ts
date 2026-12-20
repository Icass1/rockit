import {
    createElement,
    Fragment,
    useCallback,
    useContext,
    useSyncExternalStore,
    type ReactElement,
    type ReactNode,
} from "react";
import type { SyncStatus } from "@rockit/shared/models/interfaces/syncEngine";
import { SyncClientContext } from "./syncContext";

const NO_STATUS = { get: () => null, listen: () => () => undefined };

/** Whether the first sync gates the app for this status. */
export function isSyncBootstrapping(status: SyncStatus | null): boolean {
    if (!status || status.hasData) return false;
    // While the device's copy is read the client cannot tell yet whether it
    // has one, and a signed-out client has nothing left to copy.
    return status.phase !== "loading" && status.phase !== "signed-out";
}

function useSyncStatus(): SyncStatus | null {
    const client = useContext(SyncClientContext);
    const store = client?.status ?? NO_STATUS;
    const subscribe = useCallback(
        (onChange: () => void) => store.listen(onChange),
        [store]
    );
    const snapshot = useCallback(() => store.get(), [store]);
    return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/**
 * True while the signed-in user's device holds no complete copy of the
 * account and the engine is getting one: the app must not render until it
 * is done, because every feature reads from it. False without a client.
 */
export function useSyncBootstrapping(): boolean {
    return isSyncBootstrapping(useSyncStatus());
}

/**
 * Renders ``screen`` instead of the app while the first sync runs, and the
 * app otherwise. Mount it inside ``SyncProvider`` around everything that
 * shows user data: nothing of the app appears until the account is on the
 * device. Without a client (server render, signed out) it renders the app.
 *
 * While the client reads the device's copy it cannot tell yet whether the
 * first sync runs, and renders the app. ``holdWhileLoading`` renders nothing
 * then instead: a navigator that mounts during that read and is replaced by
 * ``screen`` loses its route, so the app must mount only once.
 */
export function SyncBootstrapGate({
    screen,
    holdWhileLoading = false,
    children,
}: {
    screen: ReactNode;
    holdWhileLoading?: boolean;
    children?: ReactNode;
}): ReactElement {
    const status = useSyncStatus();
    const loading = !!status && !status.hasData && status.phase === "loading";
    return createElement(
        Fragment,
        null,
        isSyncBootstrapping(status)
            ? screen
            : holdWhileLoading && loading
              ? null
              : children
    );
}
