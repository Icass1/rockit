import {
    createElement,
    useEffect,
    useRef,
    useState,
    type ReactElement,
    type ReactNode,
} from "react";
import { rockitSyncMutations } from "@rockit/shared/lib/sync/domain/mutations/rockitSyncMutations";
import {
    ROCKIT_SYNC_SCHEMA_VERSION,
    ROCKIT_SYNC_TABLES,
} from "@rockit/shared/lib/sync/domain/rockitSyncSchema";
import { setActiveSync } from "@rockit/shared/lib/sync/engine/activeSync";
import { RemoteQueryClient } from "@rockit/shared/lib/sync/engine/remoteQuery";
import { SyncClient } from "@rockit/shared/lib/sync/engine/syncClient";
import type {
    SyncLogger,
    SyncSocket,
    SyncStorage,
} from "@rockit/shared/models/interfaces/syncEngine";
import type { RockitSyncViewer } from "@rockit/shared/models/types/syncMutations";
import {
    RemoteQueryContext,
    SyncClientContext,
    SyncViewerContext,
} from "./syncContext";

/** What a platform supplies to run the sync engine. Pass a stable object. */
export interface SyncAdapters {
    /** Durable storage of one account's data on this device. */
    createStorage(userPublicId: string): SyncStorage;
    /** The WebSocket to ``url``; defaults to the global ``WebSocket``. */
    createSocket?(url: string): SyncSocket;
    /**
     * Calls ``listener`` when reconnecting is worth trying at once: the app
     * returns to the foreground or the network comes back. Returns a cleanup.
     */
    subscribeToResume?(listener: () => void): () => void;
    /**
     * Calls ``listener`` when the app goes to the background, the last moment
     * to send the outbox before the platform may suspend it. Returns a cleanup.
     */
    subscribeToBackground?(listener: () => void): () => void;
    /** Receives what the engine does, for debugging; omit to log nothing. */
    logger?: SyncLogger;
}

export interface SyncProviderProps {
    /** ``ws(s)://host/sync/v1`` */
    url: string;
    /** The signed-in user, or null when nobody is signed in. */
    viewer: RockitSyncViewer | null;
    adapters: SyncAdapters;
    /**
     * Called after the server refused the session (WebSocket close 4001) and
     * this device's copy of the account was wiped. The app ends its own
     * session here: clear the viewer and go to the login screen.
     */
    onUnauthorized?: () => void;
    /**
     * Rendered until the viewer's client exists, with null sync contexts. Pass
     * the same tree as ``children`` to render the app without data meanwhile;
     * the switch to ``children`` then keeps every component mounted.
     */
    fallback?: ReactNode;
    children?: ReactNode;
}

/**
 * Runs one sync client for the signed-in user and provides it to the tree.
 * A different user gets a new client; the previous one is stopped first.
 */
export function SyncProvider({
    url,
    viewer,
    adapters,
    onUnauthorized,
    fallback = null,
    children,
}: SyncProviderProps): ReactElement {
    const onUnauthorizedRef = useRef(onUnauthorized);
    useEffect(() => {
        onUnauthorizedRef.current = onUnauthorized;
    }, [onUnauthorized]);
    // The client remembers whose it is, so a render between a change of user
    // and the effect that replaces the client never shows the previous account.
    const [session, setSession] = useState<{
        client: SyncClient;
        remote: RemoteQueryClient;
        publicId: string;
    } | null>(null);
    const publicId = viewer?.publicId ?? null;
    const username = viewer?.username ?? null;

    useEffect(() => {
        if (publicId === null || username === null) {
            setSession(null);
            return;
        }
        const storage = adapters.createStorage(publicId);
        const next = new SyncClient({
            url,
            schemaVersion: ROCKIT_SYNC_SCHEMA_VERSION,
            storage,
            tables: ROCKIT_SYNC_TABLES,
            mutations: rockitSyncMutations({ publicId, username }),
            createSocket: adapters.createSocket
                ? (socketUrl) => adapters.createSocket!(socketUrl)
                : undefined,
            logger: adapters.logger,
        });
        // Remote queries share the account's storage and are wiped with it.
        const remote = new RemoteQueryClient({
            storage,
            sync: next,
            logger: adapters.logger,
        });
        setSession({ client: next, remote, publicId });
        // Managers outside React (the queue) read the same account's copy.
        const clearActive = setActiveSync({ client: next, remote });
        void remote.load();
        void next.start();
        const unsubscribe = adapters.subscribeToResume?.(() => {
            next.reconnectNow();
            next.flushOutbox();
        });
        const stopBackground = adapters.subscribeToBackground?.(() =>
            next.flushOutbox()
        );
        // A refused session signs out on every platform: wipe, then tell the app.
        const stopWatching = next.status.listen((status) => {
            if (status.phase !== "unauthorized") return;
            void next.reset().then(() => onUnauthorizedRef.current?.());
        });
        return () => {
            clearActive();
            stopWatching();
            unsubscribe?.();
            stopBackground?.();
            next.stop();
        };
    }, [url, adapters, publicId, username]);

    const ready =
        session !== null &&
        viewer !== null &&
        session.publicId === viewer.publicId;
    // The providers stay in place whatever the state, so swapping the fallback
    // for the children never remounts them: an app may pass its own tree as the
    // fallback and render it, without data, before the client exists.
    return createElement(
        SyncClientContext.Provider,
        { value: ready ? session.client : null },
        createElement(
            RemoteQueryContext.Provider,
            { value: ready ? session.remote : null },
            createElement(
                SyncViewerContext.Provider,
                { value: ready ? viewer : null },
                ready ? children : fallback
            )
        )
    );
}
