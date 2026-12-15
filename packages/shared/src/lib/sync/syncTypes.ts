import type { ZodType } from "zod";

/** A row reference: the table and the key of another row. */
export interface SyncRowRef {
    table: string;
    key: string;
}

/** A table the engine keeps on the device. */
export interface SyncTableDefinition<T = unknown> {
    name: string;
    /** Validates every row received from the server. */
    schema: ZodType<T>;
    /** Rows this row points at; missing ones are fetched from the server. */
    references?: (row: T) => SyncRowRef[];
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
    schemaVersion: number;
    subscriptions: string[];
}

export type SyncStoredRow = [table: string, key: string, value: unknown];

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

export interface SyncRejection {
    mutationId: string;
    name: string;
    error: string;
}

/** A table definition with its row type erased, so tables of any type share a list. */
export interface SyncTable {
    name: string;
    schema: ZodType<unknown>;
    references?: (row: unknown) => SyncRowRef[];
}

/** A mutation definition with its argument type erased. */
export interface SyncMutation {
    name: string;
    apply: (tx: SyncWriteTransaction, args: unknown) => void;
}

export function defineSyncTable<T>(
    definition: SyncTableDefinition<T>
): SyncTable {
    const references = definition.references;
    return {
        name: definition.name,
        schema: definition.schema,
        references: references ? (row) => references(row as T) : undefined,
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
