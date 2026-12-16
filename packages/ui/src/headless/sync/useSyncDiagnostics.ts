import { useEffect, useState } from "react";
import type { SyncDiagnostics } from "@rockit/shared/models/interfaces/syncEngine";
import { useSyncClient } from "./useSyncClient";

/** How often a diagnostics panel refreshes its row counts, in milliseconds. */
export const SYNC_DIAGNOSTICS_REFRESH_MS = 1000;

/**
 * The client's diagnostics, refreshed on every status change and every
 * ``refreshMs`` (row counts and round-trip times change without one).
 */
export function useSyncDiagnostics(
    refreshMs = SYNC_DIAGNOSTICS_REFRESH_MS
): SyncDiagnostics {
    const client = useSyncClient();
    const [diagnostics, setDiagnostics] = useState(() => client.diagnostics());
    useEffect(() => {
        const refresh = () => setDiagnostics(client.diagnostics());
        refresh();
        const timer = setInterval(refresh, refreshMs);
        const unlisten = client.status.listen(refresh);
        return () => {
            clearInterval(timer);
            unlisten();
        };
    }, [client, refreshMs]);
    return diagnostics;
}
