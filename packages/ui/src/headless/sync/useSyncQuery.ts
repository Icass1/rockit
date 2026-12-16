import { useCallback, useContext, useMemo, useSyncExternalStore } from "react";
import type { SyncReader } from "@rockit/shared/models/interfaces/syncEngine";
import { SyncClientContext } from "./syncContext";

/**
 * Read synced rows. ``read`` runs against the local copy and records the rows,
 * tables and index values it touches; the component re-renders only when one
 * of them changes and the result is no longer structurally equal.
 *
 * ``deps`` lists every value ``read`` closes over, as for ``useMemo``.
 */
export function useSyncQuery<T>(
    read: (reader: SyncReader) => T,
    deps: readonly unknown[]
): T {
    const client = useContext(SyncClientContext);
    if (!client) throw new Error("useSyncQuery outside SyncProvider");
    const query = useMemo(
        () => client.query(read),
        // ``read`` is described by ``deps``.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [client, ...deps]
    );
    const subscribe = useCallback(
        (onChange: () => void) => query.listen(onChange),
        [query]
    );
    const snapshot = useCallback(() => query.get(), [query]);
    return useSyncExternalStore(subscribe, snapshot, snapshot);
}
