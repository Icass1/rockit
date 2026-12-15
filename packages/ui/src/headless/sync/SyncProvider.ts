import {
    createElement,
    useEffect,
    useRef,
    useState,
    type ReactElement,
    type ReactNode,
} from "react";
import {
    ROCKIT_SYNC_SCHEMA_VERSION,
    ROCKIT_SYNC_TABLES,
    rockitSyncMutations,
} from "@rockit/shared/lib/sync/rockitSync";
import { SyncClient } from "@rockit/shared/lib/sync/syncClient";
import type {
    SyncSocket,
    SyncStorage,
} from "@rockit/shared/lib/sync/syncTypes";
import type { RockitSyncViewer } from "@rockit/shared/models/types/syncMutations";
import { SyncClientContext, SyncViewerContext } from "./syncContext";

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
    /** Rendered until the viewer's client exists. */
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
        publicId: string;
    } | null>(null);
    const publicId = viewer?.publicId ?? null;
    const username = viewer?.username ?? null;

    useEffect(() => {
        if (publicId === null || username === null) {
            setSession(null);
            return;
        }
        const next = new SyncClient({
            url,
            schemaVersion: ROCKIT_SYNC_SCHEMA_VERSION,
            storage: adapters.createStorage(publicId),
            tables: ROCKIT_SYNC_TABLES,
            mutations: rockitSyncMutations({ publicId, username }),
            createSocket: adapters.createSocket
                ? (socketUrl) => adapters.createSocket!(socketUrl)
                : undefined,
        });
        setSession({ client: next, publicId });
        void next.start();
        const unsubscribe = adapters.subscribeToResume?.(() =>
            next.reconnectNow()
        );
        // A refused session signs out on every platform: wipe, then tell the app.
        const stopWatching = next.status.listen((status) => {
            if (status.phase !== "unauthorized") return;
            void next.reset().then(() => onUnauthorizedRef.current?.());
        });
        return () => {
            stopWatching();
            unsubscribe?.();
            next.stop();
        };
    }, [url, adapters, publicId, username]);

    if (!session || !viewer || session.publicId !== viewer.publicId)
        return createElement(SyncFallback, null, fallback);
    return createElement(
        SyncClientContext.Provider,
        { value: session.client },
        createElement(SyncViewerContext.Provider, { value: viewer }, children)
    );
}

function SyncFallback({ children }: { children?: ReactNode }): ReactElement {
    return createElement(SyncClientContext.Provider, { value: null }, children);
}
