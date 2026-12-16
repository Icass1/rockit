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

/**
 * True while the signed-in user's device holds no complete copy of the
 * account and the engine is getting one: the app must not render until it
 * is done, because every feature reads from it. False without a client.
 */
export function useSyncBootstrapping(): boolean {
    const client = useContext(SyncClientContext);
    const store = client?.status ?? NO_STATUS;
    const subscribe = useCallback(
        (onChange: () => void) => store.listen(onChange),
        [store]
    );
    const snapshot = useCallback(() => store.get(), [store]);
    return isSyncBootstrapping(
        useSyncExternalStore(subscribe, snapshot, snapshot)
    );
}

/**
 * Renders ``screen`` instead of the app while the first sync runs, and the
 * app otherwise. Mount it inside ``SyncProvider`` around everything that
 * shows user data: nothing of the app appears until the account is on the
 * device. Without a client (server render, signed out) it renders the app.
 */
export function SyncBootstrapGate({
    screen,
    children,
}: {
    screen: ReactNode;
    children?: ReactNode;
}): ReactElement {
    return createElement(
        Fragment,
        null,
        useSyncBootstrapping() ? screen : children
    );
}
