import type { ZodType } from "zod";
import type { SyncLogger, SyncStorage } from "@/models/interfaces/syncEngine";

/**
 * Data the engine cannot sync (provider search, stats, recommendations…),
 * read through a cache: the last value at once, then a refresh from the server.
 */
export interface RemoteQueryDefinition<P, T> {
    /** Unique among remote queries, e.g. ``stats.summary``. */
    name: string;
    /** Validates every value, fetched or read back from storage. */
    schema: ZodType<T>;
    /**
     * Reads the value from the server. Throw to report a failure; the message
     * becomes the state's ``error``. Pass ``signal`` on to the request, so an
     * outdated request is cancelled.
     */
    fetch: (params: P, signal: AbortSignal) => Promise<T>;
    /** Identifies ``params`` in the cache; defaults to their sorted JSON. */
    key?: (params: P) => string;
    /** Sync tables whose server changes make the value outdated. */
    invalidatedBy?: readonly string[];
    /**
     * How long a value is fresh, in milliseconds. A fresh value is not fetched
     * again when a screen opens. Defaults to 0: every opening revalidates.
     */
    freshForMs?: number;
}

export interface RemoteQueryState<T> {
    /** The latest valid value, cached or fetched; undefined until one exists. */
    data: T | undefined;
    /** When ``data`` arrived from the server, in milliseconds since the epoch. */
    updatedAt: number | null;
    /** A request for this query is in flight. */
    fetching: boolean;
    /** Why the latest request failed; cleared by the next success. */
    error: string | null;
}

export interface RemoteQueryHandle<T> {
    get(): RemoteQueryState<T>;
    listen(listener: () => void): () => void;
    /** Fetch now, whatever the value's age. */
    refetch(): void;
}

export interface RemoteQuerySyncSource {
    /** Calls ``listener`` with the tables whose server data changed; null means all. */
    onServerChanges(
        listener: (tables: ReadonlySet<string> | null) => void
    ): () => void;
    onReset(handler: () => void | Promise<void>): () => void;
}

export interface RemoteQueryClientOptions {
    /** The account's sync storage; the cache lives beside its rows. */
    storage: Pick<SyncStorage, "loadCache" | "writeCache">;
    /** Invalidates queries by table and wipes the cache with the account. */
    sync?: RemoteQuerySyncSource;
    /** Entries kept on the device; the least recently updated go first. */
    maxEntries?: number;
    now?: () => number;
    /** Receives fetches and their durations, for debugging. */
    logger?: SyncLogger;
}
