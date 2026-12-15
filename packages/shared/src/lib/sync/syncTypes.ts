import type { ZodType } from "zod";

/** A row reference: the table and the key of another row. */
export interface SyncRowRef {
    table: string;
    key: string;
}

/** The values a row is filed under in one index; none files it nowhere. */
export type SyncIndexValues = string | readonly string[] | null | undefined;

/** A table the engine keeps on the device. */
export interface SyncTableDefinition<T = unknown> {
    name: string;
    /** Validates every row received from the server. */
    schema: ZodType<T>;
    /** Rows this row points at; missing ones are fetched from the server. */
    references?: (row: T) => SyncRowRef[];
    /**
     * Secondary indexes, by name. Each maps a visible row to the values it is
     * filed under, so selectors find rows by value instead of scanning the table.
     * Read one as ``syncIndexName(table, name)``.
     */
    indexes?: Record<string, (row: T) => SyncIndexValues>;
}

/** Read and write access to the visible state, given to optimistic mutations. */
export interface SyncWriteTransaction {
    get<T>(table: string, key: string): T | undefined;
    put<T>(table: string, key: string, value: T): void;
    delete(table: string, key: string): void;
}

/**
 * A mutation the client applies at once and the server confirms or rejects.
 * ``apply`` must be deterministic: it runs again whenever server data arrives
 * while the mutation is still pending.
 */
export interface SyncMutationDefinition<A = unknown> {
    name: string;
    apply: (tx: SyncWriteTransaction, args: A) => void;
}

export interface SyncPendingMutation {
    id: string;
    name: string;
    args: unknown;
    /** Log position that contains the accepted mutation, once the server answered. */
    ackCursor: number | null;
}

export interface SyncMeta {
    cursor: number | null;
    /** The client's own schema when the rows were stored; another one discards them. */
    schemaVersion: number;
    /**
     * The server's schema the rows arrived in, sent back in ``hello``. A client
     * built for an older schema then bootstraps once per server schema instead
     * of on every connection.
     */
    serverSchemaVersion?: number;
    subscriptions: string[];
}

export type SyncStoredRow = [table: string, key: string, value: unknown];

/** A remote-query result kept on the device between visits. */
export interface SyncCacheEntry {
    /** ``<query name>\u0000<params key>`` */
    key: string;
    value: unknown;
    /** When the server sent the value, in milliseconds since the epoch. */
    updatedAt: number;
}

export interface SyncCacheWrite {
    puts: SyncCacheEntry[];
    deletes: string[];
}

export interface SyncStorageSnapshot {
    meta: SyncMeta | null;
    rows: SyncStoredRow[];
    pending: SyncPendingMutation[];
    /** The platform removed a copy this device held; the client re-bootstraps. */
    evicted?: boolean;
}

export interface SyncStorageWrite {
    /** Remove every row before applying the rest of the write. */
    replaceAll?: boolean;
    puts: SyncStoredRow[];
    deletes: Array<[table: string, key: string]>;
    meta?: SyncMeta;
    pending?: SyncPendingMutation[];
}

/** Durable storage of one user's synced data, implemented per platform. */
export interface SyncStorage {
    load(): Promise<SyncStorageSnapshot>;
    write(change: SyncStorageWrite): Promise<void>;
    /**
     * Remote-query results, kept apart from the rows: a bootstrap's
     * ``replaceAll`` leaves them alone, ``clear`` removes them.
     */
    loadCache(): Promise<SyncCacheEntry[]>;
    writeCache(change: SyncCacheWrite): Promise<void>;
    /** Remove everything: rows, meta, pending mutations and cached results. */
    clear(): Promise<void>;
    /**
     * Ask the platform to keep this data under storage pressure. Resolves to
     * whether it will; adapters whose storage is always durable leave it out.
     */
    persist?(): Promise<boolean>;
}

/** The subset of the WebSocket API the engine uses. */
export interface SyncSocket {
    readonly readyState: number;
    onopen: ((event: unknown) => void) | null;
    onmessage: ((event: { data: unknown }) => void) | null;
    onclose: ((event: { code: number; reason: string }) => void) | null;
    onerror: ((event: unknown) => void) | null;
    send(data: string): void;
    close(code?: number, reason?: string): void;
}

export type SyncPhase =
    | "loading"
    | "connecting"
    | "bootstrapping"
    | "catching-up"
    | "live"
    | "offline"
    | "unauthorized"
    /** The server no longer speaks this client's protocol; the app must be updated. */
    | "unsupported"
    | "signed-out"
    | "error";

export interface SyncStatus {
    phase: SyncPhase;
    /** True once the device holds a complete copy and can render without the network. */
    hasData: boolean;
    /** Bootstrap progress, from 0 to 1, while ``phase`` is ``bootstrapping``. */
    progress: number;
    cursor: number | null;
    pendingMutations: number;
    error: string | null;
    /** Whether the platform keeps the data under storage pressure; null until known. */
    storagePersisted: boolean | null;
    /** The device's copy was lost (evicted or unreadable) and is being downloaded again. */
    storageEvicted: boolean;
}

/** A snapshot for a development panel; see ``SyncClient.diagnostics``. */
export interface SyncDiagnostics {
    phase: SyncPhase;
    cursor: number | null;
    pendingMutations: number;
    /** From sending the latest answered mutation to its answer; null until one is answered. */
    roundTripMs: number | null;
    /** Visible rows per client table, pending mutations included. */
    rows: Record<string, number>;
}

export interface SyncRejection {
    mutationId: string;
    name: string;
    error: string;
}

/**
 * What one applied batch changed in the visible rows. ``full`` means every row
 * may have changed (a bootstrap or a load from storage); ``rows`` then is empty.
 */
export interface SyncChangeSet {
    full: boolean;
    /** Table name to the keys whose visible value changed. */
    rows: ReadonlyMap<string, ReadonlySet<string>>;
    /** Index name to the values whose set of keys changed. */
    indexes: ReadonlyMap<string, ReadonlySet<string>>;
}

/** Synchronous reads of the visible rows, as queries and selectors see them. */
export interface SyncReader {
    get<T>(table: string, key: string): T | undefined;
    has(table: string, key: string): boolean;
    /** Every visible row of a table. A query that lists a table re-runs on any change to it. */
    list<T>(table: string): readonly T[];
    /**
     * Keys of the visible rows filed under ``value`` in an index (named with
     * ``syncIndexName``), in the order they were filed.
     */
    index(index: string, value: string): readonly string[];
}

/** A table definition with its row type erased, so tables of any type share a list. */
export interface SyncTable {
    name: string;
    schema: ZodType<unknown>;
    references?: (row: unknown) => SyncRowRef[];
    indexes?: Record<string, (row: unknown) => SyncIndexValues>;
}

/** The full name of a table's index: ``<table>.<index>``. */
export function syncIndexName(table: string, index: string): string {
    return `${table}.${index}`;
}

/** A mutation definition with its argument type erased. */
export interface SyncMutation {
    name: string;
    apply: (tx: SyncWriteTransaction, args: unknown) => void;
    /** An outbox event: sent with the next flush instead of at once. */
    deferred?: boolean;
}

/**
 * A write-only event (a listen, a skip) kept in the outbox until the server
 * takes it. It travels the pending-mutation path: persisted, sent with an id
 * the server runs once, and its optional ``apply`` updates local derived rows
 * (such as ``recent``) until the server's own rows arrive.
 */
export interface SyncEventDefinition<A = unknown> {
    name: string;
    apply?: (tx: SyncWriteTransaction, args: A) => void;
}

export function defineSyncTable<T>(
    definition: SyncTableDefinition<T>
): SyncTable {
    const references = definition.references;
    const indexes = definition.indexes
        ? Object.fromEntries(
              Object.entries(definition.indexes).map(([name, values]) => [
                  name,
                  (row: unknown) => values(row as T),
              ])
          )
        : undefined;
    return {
        name: definition.name,
        schema: definition.schema,
        references: references ? (row) => references(row as T) : undefined,
        indexes,
    };
}

export function defineSyncMutation<A>(
    definition: SyncMutationDefinition<A>
): SyncMutation {
    return {
        name: definition.name,
        apply: (tx, args) => definition.apply(tx, args as A),
    };
}

export function defineSyncEvent<A>(
    definition: SyncEventDefinition<A>
): SyncMutation {
    const apply = definition.apply;
    return {
        name: definition.name,
        apply: apply ? (tx, args) => apply(tx, args as A) : () => undefined,
        deferred: true,
    };
}
