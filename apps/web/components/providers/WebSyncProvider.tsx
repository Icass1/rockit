"use client";

import { useCallback, useMemo, type JSX, type ReactNode } from "react";
import { SyncProvider } from "@rockit/ui/headless/sync";
import { WEB_SYNC_URL, webSyncAdapters } from "@/lib/runtime/webSyncAdapters";
import { useRuntimeServices } from "@/components/providers/RuntimeProvider";
import { useSession } from "@/components/providers/SessionProvider";
import SyncShell from "@/components/Sync/SyncShell";

/**
 * Runs the sync engine for the signed-in user. The app renders the same tree
 * before the client exists (on the server, while signed out and during the
 * first client render), with null sync contexts, so nothing remounts.
 */
export function WebSyncProvider({
    children,
}: {
    children: ReactNode;
}): JSX.Element {
    const session = useSession();
    const { userManager } = useRuntimeServices();
    const publicId = session?.publicId ?? null;
    const username = session?.username ?? null;
    const viewer = useMemo(
        () => (publicId && username !== null ? { publicId, username } : null),
        [publicId, username]
    );
    // The server refused the session and the device's copy is already wiped:
    // refreshing the session finds it gone and returns to the login screen.
    const onUnauthorized = useCallback(() => {
        void userManager.updateAsync();
    }, [userManager]);
    const app = (
        <>
            {children}
            <SyncShell />
        </>
    );
    return (
        <SyncProvider
            url={WEB_SYNC_URL}
            viewer={viewer}
            adapters={webSyncAdapters}
            onUnauthorized={onUnauthorized}
            fallback={app}
        >
            {app}
        </SyncProvider>
    );
}
