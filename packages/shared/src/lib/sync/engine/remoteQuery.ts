import type { ZodType } from "zod";
import type { SyncCacheEntry, SyncStorage } from "@/lib/sync/engine/syncTypes";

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

export function defineRemoteQuery<P, T>(
    definition: RemoteQueryDefinition<P, T>
): RemoteQueryDefinition<P, T> {
    return definition;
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

/** One query's state, readable with ``useSyncAtom``. */
export interface RemoteQueryHandle<T> {
    get(): RemoteQueryState<T>;
    listen(listener: () => void): () => void;
    /** Fetch now, whatever the value's age. */
    refetch(): void;
}

/** What the cache needs of the sync client; ``SyncClient`` provides it. */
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
}

const DEFAULT_MAX_ENTRIES = 200;
const FAILED = "REMOTE_QUERY_FAILED";
const INVALID = "REMOTE_QUERY_INVALID";

interface Entry {
    name: string;
    /** Validated value, or the raw stored value until a definition reads it. */
    value: unknown;
    validated: boolean;
    updatedAt: number;
    stale: boolean;
}

interface Slot {
    key: string;
    definition: RemoteQueryDefinition<unknown, unknown>;
    params: unknown;
    state: RemoteQueryState<unknown>;
    listeners: Set<() => void>;
    controller: AbortController | null;
}

/**
 * The remote-query cache of one account. Values are served synchronously from
 * memory, revalidated in the background, validated with Zod and persisted
 * through the account's sync storage.
 */
export class RemoteQueryClient {
    private readonly entries = new Map<string, Entry>();
    private readonly slots = new Map<string, Slot>();
    private readonly definitions = new Map<
        string,
        RemoteQueryDefinition<unknown, unknown>
    >();
    private readonly maxEntries: number;
    private readonly now: () => number;
    private loaded: Promise<void> | null = null;
    private closed = false;
    private readonly cleanups: Array<() => void> = [];

    constructor(private readonly options: RemoteQueryClientOptions) {
        this.maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
        this.now = options.now ?? Date.now;
        if (options.sync) {
            this.cleanups.push(
                options.sync.onServerChanges((tables) =>
                    this.invalidateTables(tables)
                ),
                options.sync.onReset(() => this.reset())
            );
        }
    }

    /** Read the stored cache once; queries opened before it finishes get it then. */
    load(): Promise<void> {
        this.loaded ??= this.options.storage
            .loadCache()
            .then((stored) => {
                if (this.closed) return;
                for (const item of stored) this.restore(item);
                for (const slot of this.slots.values()) this.refreshSlot(slot);
            })
            .catch(() => undefined);
        return this.loaded;
    }

    /** The query for ``params``. Listening to it revalidates a stale value. */
    query<P, T>(
        definition: RemoteQueryDefinition<P, T>,
        params: P
    ): RemoteQueryHandle<T> {
        const key = remoteQueryKey(definition, params);
        const erased = definition as RemoteQueryDefinition<unknown, unknown>;
        this.definitions.set(definition.name, erased);
        // Look the slot up on every call: an unused one is dropped and remade.
        const slot = () => this.slot(key, erased, params);
        return {
            get: () => slot().state as RemoteQueryState<T>,
            listen: (listener) => this.listen(slot(), listener),
            refetch: () => this.fetch(slot()),
        };
    }

    /** Mark every value of a query outdated and refetch the open ones. */
    invalidate(name: string): void {
        for (const entry of this.entries.values()) {
            if (entry.name === name) entry.stale = true;
        }
        for (const slot of this.slots.values()) {
            if (slot.definition.name === name && slot.listeners.size)
                this.fetch(slot);
        }
    }

    /** Forget every value and cancel requests; the storage is wiped by the client. */
    reset(): void {
        this.closed = true;
        for (const slot of this.slots.values()) {
            slot.controller?.abort();
            slot.controller = null;
            this.setState(slot, {
                data: undefined,
                updatedAt: null,
                fetching: false,
                error: null,
            });
        }
        this.entries.clear();
        this.cleanups.splice(0).forEach((cleanup) => cleanup());
    }

    private slot(
        key: string,
        definition: RemoteQueryDefinition<unknown, unknown>,
        params: unknown
    ): Slot {
        const existing = this.slots.get(key);
        if (existing) return existing;
        if (this.slots.size >= this.maxEntries) this.pruneSlots();
        const slot: Slot = {
            key,
            definition,
            params,
            state: {
                data: undefined,
                updatedAt: null,
                fetching: false,
                error: null,
            },
            listeners: new Set(),
            controller: null,
        };
        this.slots.set(key, slot);
        this.refreshSlot(slot);
        return slot;
    }

    /** Forget slots nobody listens to; their values stay in the cache. */
    private pruneSlots(): void {
        for (const [key, slot] of this.slots) {
            if (!slot.listeners.size && !slot.controller)
                this.slots.delete(key);
        }
    }

    private listen(slot: Slot, listener: () => void): () => void {
        const first = slot.listeners.size === 0;
        slot.listeners.add(listener);
        if (first && !slot.controller && this.isStale(slot)) this.fetch(slot);
        return () => {
            slot.listeners.delete(listener);
            // A screen that closes or moves to other params no longer needs the
            // answer; re-listening in the same tick (React Strict Mode) keeps it.
            queueMicrotask(() => {
                if (slot.listeners.size) return;
                slot.controller?.abort();
                slot.controller = null;
                if (slot.state.fetching)
                    this.setState(slot, { ...slot.state, fetching: false });
                if (this.slots.get(slot.key) === slot)
                    this.slots.delete(slot.key);
            });
        };
    }

    private isStale(slot: Slot): boolean {
        const entry = this.entries.get(slot.key);
        if (!entry) return true;
        if (entry.stale) return true;
        const freshFor = slot.definition.freshForMs ?? 0;
        return this.now() - entry.updatedAt >= freshFor;
    }

    private fetch(slot: Slot): void {
        if (this.closed) return;
        // A newer request makes the one in flight outdated.
        slot.controller?.abort();
        const controller = new AbortController();
        slot.controller = controller;
        this.setState(slot, { ...slot.state, fetching: true });
        void slot.definition
            .fetch(slot.params, controller.signal)
            .then(
                (value) => {
                    if (controller.signal.aborted || this.closed) return;
                    const parsed = slot.definition.schema.safeParse(value);
                    if (!parsed.success) return this.fail(slot, INVALID);
                    this.store(slot, parsed.data);
                },
                (error: unknown) => {
                    if (controller.signal.aborted || this.closed) return;
                    this.fail(slot, errorCode(error));
                }
            )
            .finally(() => {
                if (slot.controller === controller) slot.controller = null;
            });
    }

    private fail(slot: Slot, error: string): void {
        this.setState(slot, { ...slot.state, fetching: false, error });
    }

    private store(slot: Slot, value: unknown): void {
        const updatedAt = this.now();
        this.entries.delete(slot.key);
        this.entries.set(slot.key, {
            name: slot.definition.name,
            value,
            validated: true,
            updatedAt,
            stale: false,
        });
        this.setState(slot, {
            data: value,
            updatedAt,
            fetching: false,
            error: null,
        });
        const evicted = this.evict();
        void this.options.storage
            .writeCache({
                puts: [{ key: slot.key, value, updatedAt }],
                deletes: evicted,
            })
            .catch(() => undefined);
    }

    /** Drop the least recently updated entries beyond the limit. */
    private evict(): string[] {
        const evicted: string[] = [];
        for (const key of this.entries.keys()) {
            if (this.entries.size <= this.maxEntries) break;
            if (this.slots.get(key)?.listeners.size) continue;
            this.entries.delete(key);
            evicted.push(key);
        }
        return evicted;
    }

    private restore(item: SyncCacheEntry): void {
        if (this.entries.has(item.key)) return;
        const name = item.key.split(KEY_SEPARATOR, 1)[0];
        this.entries.set(item.key, {
            name,
            value: item.value,
            validated: false,
            updatedAt: item.updatedAt,
            stale: false,
        });
    }

    /** Show the slot's cached value, validating a stored one on first read. */
    private refreshSlot(slot: Slot): void {
        const entry = this.entries.get(slot.key);
        if (!entry) return;
        if (!entry.validated) {
            const parsed = slot.definition.schema.safeParse(entry.value);
            if (!parsed.success) {
                this.entries.delete(slot.key);
                void this.options.storage
                    .writeCache({ puts: [], deletes: [slot.key] })
                    .catch(() => undefined);
                return;
            }
            entry.value = parsed.data;
            entry.validated = true;
        }
        if (
            slot.state.updatedAt !== null &&
            slot.state.updatedAt >= entry.updatedAt
        )
            return;
        this.setState(slot, {
            ...slot.state,
            data: entry.value,
            updatedAt: entry.updatedAt,
        });
        if (slot.listeners.size && this.isStale(slot) && !slot.controller)
            this.fetch(slot);
    }

    private invalidateTables(tables: ReadonlySet<string> | null): void {
        for (const definition of this.definitions.values()) {
            const watched = definition.invalidatedBy ?? [];
            if (watched.some((table) => tables === null || tables.has(table)))
                this.invalidate(definition.name);
        }
    }

    private setState(slot: Slot, state: RemoteQueryState<unknown>): void {
        slot.state = state;
        for (const listener of [...slot.listeners]) listener();
    }
}

const KEY_SEPARATOR = "\u0000";

/** The cache key of a query and its params. */
export function remoteQueryKey<P, T>(
    definition: RemoteQueryDefinition<P, T>,
    params: P
): string {
    const paramsKey = definition.key
        ? definition.key(params)
        : stableStringify(params);
    return `${definition.name}${KEY_SEPARATOR}${paramsKey}`;
}

function stableStringify(value: unknown): string {
    return (
        JSON.stringify(value, (_key, item: unknown) =>
            item && typeof item === "object" && !Array.isArray(item)
                ? Object.fromEntries(
                      Object.entries(item as Record<string, unknown>).sort(
                          ([a], [b]) => a.localeCompare(b)
                      )
                  )
                : item
        ) ?? "null"
    );
}

function errorCode(error: unknown): string {
    return error instanceof Error && error.message ? error.message : FAILED;
}
