import { useCallback, useMemo, type ReactNode } from "react";
import { mobileSyncAdapters } from "@/platform/sync";
import { useStore } from "@nanostores/react";
import { BACKEND_URL } from "@rockit/shared";
import { SyncBootstrapGate, SyncProvider } from "@rockit/ui/headless/sync";
import { useRouter } from "expo-router";
import { rockIt } from "@/lib/rockit/rockIt";
import { endRefusedSession } from "@/lib/session";
import SyncBootstrapFullScreen from "@/components/Sync/SyncBootstrapFullScreen";

/** ``ws(s)://<backend>/sync/v1`` */
const MOBILE_SYNC_URL = `${BACKEND_URL.replace(/^http/, "ws")}/sync/v1`;

/**
 * Runs the sync engine for the signed-in user, on SQLite on the APK and on
 * IndexedDB on the PWA. While the device holds no copy of the account yet,
 * the first sync's progress replaces the app until the copy is complete.
 */
export default function MobileSyncProvider({
    children,
}: {
    children: ReactNode;
}) {
    const router = useRouter();
    const session = useStore(rockIt.userManager.sessionAtom);
    const publicId = session?.publicId ?? null;
    const username = session?.username ?? null;
    const viewer = useMemo(
        () => (publicId && username !== null ? { publicId, username } : null),
        [publicId, username]
    );
    // The server refused the session and the device's copy is already wiped.
    const onUnauthorized = useCallback(() => {
        void endRefusedSession().finally(() => router.replace("/(auth)/login"));
    }, [router]);
    return (
        <SyncProvider
            url={MOBILE_SYNC_URL}
            viewer={viewer}
            adapters={mobileSyncAdapters}
            onUnauthorized={onUnauthorized}
        >
            {/* The tabs mount once the gate knows, so a deep link keeps its route. */}
            <SyncBootstrapGate
                screen={<SyncBootstrapFullScreen />}
                holdWhileLoading
            >
                {children}
            </SyncBootstrapGate>
        </SyncProvider>
    );
}
