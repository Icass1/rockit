"use client";

import { createContext, useContext, useMemo } from "react";
import { useStore } from "@nanostores/react";
import type { SyncClient } from "@/lib/sync/syncClient";
import type { SyncStore } from "@/lib/sync/syncStore";

export const SyncClientContext = createContext<SyncClient | null>(null);

export function useSyncClient(): SyncClient {
    const client = useContext(SyncClientContext);
    if (!client) throw new Error("useSyncClient outside SyncProvider");
    return client;
}

/** Read synced rows; re-renders only when one of ``tables`` changes. */
export function useSyncQuery<T>(
    tables: string[],
    read: (store: SyncStore) => T,
    deps: unknown[]
): T {
    const client = useSyncClient();
    const query = useMemo(
        () => client.query(tables, read),
        // ``tables`` and ``read`` are described by ``deps``.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [client, ...deps]
    );
    return useStore(query);
}
