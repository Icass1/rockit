import { useContext, useEffect, type ReactNode } from "react";
import { useStore } from "@nanostores/react";
import {
    RemoteQueryContext,
    SyncClientContext,
    SyncViewerContext,
} from "@rockit/ui/headless/sync";
import { atom } from "nanostores";

type SyncContexts = {
    client: React.ContextType<typeof SyncClientContext>;
    viewer: React.ContextType<typeof SyncViewerContext>;
    remote: React.ContextType<typeof RemoteQueryContext>;
};

const NONE: SyncContexts = { client: null, viewer: null, remote: null };
const contexts = atom<SyncContexts>(NONE);

/**
 * Publishes the sync contexts of ``MobileSyncProvider``. Mount it once inside
 * the provider. Sheets and context menus render above the provider, in the
 * sheet host, and read them back through ``SyncContextBridge``.
 */
export function SyncContextSource() {
    const client = useContext(SyncClientContext);
    const viewer = useContext(SyncViewerContext);
    const remote = useContext(RemoteQueryContext);
    useEffect(() => {
        contexts.set({ client, viewer, remote });
        return () => contexts.set(NONE);
    }, [client, viewer, remote]);
    return null;
}

/** Provides the sync contexts to content rendered outside the provider. */
export function SyncContextBridge({ children }: { children: ReactNode }) {
    const { client, viewer, remote } = useStore(contexts);
    return (
        <SyncClientContext.Provider value={client}>
            <SyncViewerContext.Provider value={viewer}>
                <RemoteQueryContext.Provider value={remote}>
                    {children}
                </RemoteQueryContext.Provider>
            </SyncViewerContext.Provider>
        </SyncClientContext.Provider>
    );
}
