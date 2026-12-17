import { useCallback, useContext, useMemo, useSyncExternalStore } from "react";
import type { SyncReader } from "@rockit/shared/models/interfaces/syncEngine";
import { SyncClientContext } from "./syncContext";

const noop = (): void => undefined;

/**
 * ``useSyncQuery`` for components that also render without a sync client
 * (server render, signed out, before the client starts): ``fallback`` stands
 * in until there is one, and during hydration. Keep ``fallback`` stable.
 */
export function useOptionalSyncQuery<T>(
    read: (reader: SyncReader) => T,
    deps: readonly unknown[],
    fallback: T
): T {
    const client = useContext(SyncClientContext);
    const query = useMemo(
        () => client?.query(read) ?? null,
        // ``read`` is described by ``deps``.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [client, ...deps]
    );
    const subscribe = useCallback(
        (onChange: () => void) => query?.listen(onChange) ?? noop,
        [query]
    );
    const snapshot = useCallback(
        () => (query ? query.get() : fallback),
        [query, fallback]
    );
    return useSyncExternalStore(subscribe, snapshot, () => fallback);
}
