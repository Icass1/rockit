import { syncStorageName } from "@rockit/shared/lib/sync/engine/syncStorageName";
import type {
    SyncCacheEntry,
    SyncCacheWrite,
    SyncMeta,
    SyncPendingMutation,
    SyncStorage,
    SyncStorageSnapshot,
    SyncStorageWrite,
} from "@rockit/shared/models/interfaces/syncEngine";
import type { SyncStoredRow } from "@rockit/shared/models/types/syncEngine";
import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from "idb";

interface StoredPendingMutation {
    /** Position in the pending list; mutations are only ever appended. */
    order: number;
    mutation: SyncPendingMutation;
}

/** A row changed since the base was written; ``deleted`` marks a removed one. */
interface StoredRow {
    table: string;
    key: string;
    value?: unknown;
    deleted?: true;
}

interface SyncDB extends DBSchema {
    /** The base: rows as JSON, ``CHUNK_ROWS`` per record. */
    chunks: {
        key: number;
        value: string;
    };
    /** Rows written or deleted since the base, one record each. */
    rows: {
        key: [string, string];
        value: StoredRow;
    };
    state: {
        key: "meta" | "pending";
        value: SyncMeta | SyncPendingMutation[];
    };
    pending: {
        key: string;
        value: StoredPendingMutation;
    };
    cache: {
        key: string;
        value: SyncCacheEntry;
    };
}

/**
 * Version 2 stores each pending mutation as its own record; version 3 adds the
 * remote-query cache; version 4 adds the chunked base.
 */
const DB_VERSION = 4;
const ALL_STORES = ["chunks", "rows", "state", "pending", "cache"] as const;
const ROW_STORES = ["chunks", "rows", "state", "pending"] as const;

/**
 * Rows per base record. Reading a few hundred large strings and parsing them is
 * several times faster than reading one record per row, which is what made the
 * cold start of a large library slow.
 */
export const CHUNK_ROWS = 1000;
/** Changed rows past which a load folds them into a new base. */
export const COMPACT_AFTER_ROWS = 2000;

const rowId = (table: string, key: string) => `${table}\u0000${key}`;

/** Serialize rows as base chunks. */
function toChunks(rows: readonly SyncStoredRow[]): string[] {
    const chunks: string[] = [];
    for (let start = 0; start < rows.length; start += CHUNK_ROWS)
        chunks.push(JSON.stringify(rows.slice(start, start + CHUNK_ROWS)));
    return chunks;
}

/** The base with the rows changed since laid over it. */
function mergeRows(
    chunks: readonly SyncStoredRow[][],
    changed: readonly StoredRow[]
): SyncStoredRow[] {
    if (changed.length === 0) return chunks.flat();
    const overridden = new Set(changed.map((row) => rowId(row.table, row.key)));
    const rows: SyncStoredRow[] = [];
    for (const chunk of chunks) {
        for (const row of chunk) {
            if (!overridden.has(rowId(row[0], row[1]))) rows.push(row);
        }
    }
    for (const row of changed) {
        if (!row.deleted) rows.push([row.table, row.key, row.value]);
    }
    return rows;
}

/**
 * Records outside IndexedDB that the database once held a synced copy. If the
 * browser evicts the database but keeps this marker, the next load can tell an
 * eviction from a first start.
 */
const cursorMarker = {
    key: (name: string) => `${name}:has-cursor`,
    get(name: string): boolean {
        try {
            return globalThis.localStorage?.getItem(this.key(name)) === "1";
        } catch {
            return false;
        }
    },
    set(name: string, present: boolean): void {
        try {
            if (present) globalThis.localStorage?.setItem(this.key(name), "1");
            else globalThis.localStorage?.removeItem(this.key(name));
        } catch {
            // Without localStorage an eviction looks like a first start, which
            // still re-bootstraps correctly.
        }
    },
};

/**
 * Stores one user's synced data in its own IndexedDB database.
 *
 * Rows live in two layers. The base holds rows as JSON in chunks of
 * ``CHUNK_ROWS``; only ``replaceAll`` (a bootstrap) and compaction write it.
 * Every other write puts one record per changed row and one tombstone per
 * deleted row, so it touches only what changed. A load reads the base and lets
 * the changed rows override it; once they pass ``COMPACT_AFTER_ROWS`` it folds
 * them into a new base.
 */
export class IndexedDbSyncStorage implements SyncStorage {
    private db: Promise<IDBPDatabase<SyncDB>> | null = null;
    /** What the database holds for each pending mutation, to skip unchanged ones. */
    private stored: Map<string, { order: number; json: string }> | null = null;
    private nextOrder = 0;
    private markedCursor = false;
    /** Bumped by ``replaceAll`` and ``clear``, so an older compaction is dropped. */
    private generation = 0;
    /** Rows written since the last load; a compaction keeps their records. */
    private touchedSinceLoad = new Set<string>();
    private preloaded: Promise<SyncStorageSnapshot> | null = null;
    /** The running compaction, for tests and ``close``. */
    compaction: Promise<void> = Promise.resolve();

    /** ``name`` should identify the user; prefer ``forUser``. */
    constructor(private readonly name: string) {}

    /** Storage for one account, so accounts never share data. */
    static forUser(userPublicId: string): IndexedDbSyncStorage {
        return new IndexedDbSyncStorage(syncStorageName(userPublicId));
    }

    private open(): Promise<IDBPDatabase<SyncDB>> {
        this.db ??= openDB<SyncDB>(this.name, DB_VERSION, {
            async upgrade(db, oldVersion, _newVersion, transaction) {
                if (oldVersion < 1) {
                    db.createObjectStore("rows", {
                        keyPath: ["table", "key"],
                    });
                    db.createObjectStore("state");
                }
                if (oldVersion < 2) {
                    const pending = db.createObjectStore("pending");
                    const state = transaction.objectStore("state");
                    const legacy = (await state.get("pending")) as
                        SyncPendingMutation[] | undefined;
                    for (const [order, mutation] of (legacy ?? []).entries())
                        await pending.put({ order, mutation }, mutation.id);
                    await state.delete("pending");
                }
                if (oldVersion < 3)
                    db.createObjectStore("cache", { keyPath: "key" });
                // Rows of older versions stay in ``rows``, where they read as
                // changed rows; the first load folds them into the base.
                if (oldVersion < 4) db.createObjectStore("chunks");
            },
        });
        this.db.catch(() => {
            this.db = null;
        });
        return this.db;
    }

    /** Start reading now; the next ``load`` returns this read. */
    preload(): void {
        this.preloaded ??= this.read();
        // ``load`` reports a failure; until then it is not an unhandled one.
        this.preloaded.catch(() => undefined);
    }

    async load(): Promise<SyncStorageSnapshot> {
        const preloaded = this.preloaded;
        this.preloaded = null;
        return preloaded ?? this.read();
    }

    private async read(): Promise<SyncStorageSnapshot> {
        const db = await this.open();
        const tx = db.transaction(ROW_STORES, "readonly");
        const chunkStore = tx.objectStore("chunks");
        const [chunks, changed, meta, pending] = await Promise.all([
            // Every chunk is requested at once and parsed as it arrives, so the
            // browser reads the next one while this one is parsed.
            chunkStore
                .getAllKeys()
                .then((keys) =>
                    Promise.all(
                        keys.map((key) =>
                            chunkStore
                                .get(key)
                                .then(
                                    (json) =>
                                        JSON.parse(
                                            json ?? "[]"
                                        ) as SyncStoredRow[]
                                )
                        )
                    )
                ),
            tx.objectStore("rows").getAll(),
            tx.objectStore("state").get("meta") as Promise<
                SyncMeta | undefined
            >,
            tx.objectStore("pending").getAll(),
        ]);
        this.touchedSinceLoad = new Set();
        const rows = mergeRows(chunks, changed);
        if (changed.length > COMPACT_AFTER_ROWS) {
            // Serialized now, before the caller holds the rows and could change them.
            const base = toChunks(rows);
            const generation = this.generation;
            this.compaction = this.compaction
                .then(() => this.compact(base, changed, generation))
                .catch(() => undefined);
        }
        pending.sort((a, b) => a.order - b.order);
        this.remember(pending);
        const hasCursor = meta?.cursor !== null && meta?.cursor !== undefined;
        const evicted = !hasCursor && cursorMarker.get(this.name);
        if (evicted) cursorMarker.set(this.name, false);
        this.markedCursor = hasCursor;
        return {
            meta: meta ?? null,
            rows,
            pending: pending.map((item) => item.mutation),
            ...(evicted ? { evicted } : {}),
        };
    }

    async write(change: SyncStorageWrite): Promise<void> {
        if (change.replaceAll) {
            this.generation += 1;
            this.touchedSinceLoad.clear();
        } else {
            for (const [table, key] of change.puts)
                this.touchedSinceLoad.add(rowId(table, key));
            for (const [table, key] of change.deletes)
                this.touchedSinceLoad.add(rowId(table, key));
        }
        // Serialized before the transaction opens: one left without requests
        // while this runs would commit early.
        const base = change.replaceAll ? toChunks(change.puts) : null;
        const db = await this.open();
        if (change.pending && !this.stored) await this.readStoredPending(db);
        const tx = db.transaction(ROW_STORES, "readwrite");
        const chunks = tx.objectStore("chunks");
        const rows = tx.objectStore("rows");
        const state = tx.objectStore("state");
        const work: Promise<unknown>[] = [];
        if (base) {
            work.push(chunks.clear(), rows.clear());
            base.forEach((json, index) => work.push(chunks.put(json, index)));
        } else {
            for (const [table, key, value] of change.puts)
                work.push(rows.put({ table, key, value }));
            for (const [table, key] of change.deletes)
                work.push(rows.put({ table, key, deleted: true }));
        }
        if (change.meta) work.push(state.put(change.meta, "meta"));
        if (change.pending)
            work.push(
                ...this.writePending(tx.objectStore("pending"), change.pending)
            );
        await Promise.all([...work, tx.done]);
        if (change.meta?.cursor != null && !this.markedCursor) {
            cursorMarker.set(this.name, true);
            this.markedCursor = true;
        }
    }

    async loadCache(): Promise<SyncCacheEntry[]> {
        const db = await this.open();
        return db.getAll("cache");
    }

    async writeCache(change: SyncCacheWrite): Promise<void> {
        const db = await this.open();
        const tx = db.transaction("cache", "readwrite");
        await Promise.all([
            ...change.puts.map((entry) => tx.store.put(entry)),
            ...change.deletes.map((key) => tx.store.delete(key)),
            tx.done,
        ]);
    }

    /** Ask the browser not to evict the data; iOS evicts it otherwise. */
    async persist(): Promise<boolean> {
        const storage = globalThis.navigator?.storage;
        if (!storage?.persist) return false;
        try {
            if (await storage.persisted?.()) return true;
            return await storage.persist();
        } catch {
            return false;
        }
    }

    /** Close the connection, e.g. before the database is deleted. */
    async close(): Promise<void> {
        await this.compaction;
        const db = this.db;
        this.db = null;
        if (db) (await db).close();
    }

    /** Remove the data; a database that no longer opens is deleted instead. */
    async clear(): Promise<void> {
        this.generation += 1;
        this.touchedSinceLoad.clear();
        cursorMarker.set(this.name, false);
        this.markedCursor = false;
        this.remember([]);
        let db: IDBPDatabase<SyncDB>;
        try {
            db = await this.open();
        } catch {
            await deleteDB(this.name);
            return;
        }
        const tx = db.transaction(ALL_STORES, "readwrite");
        await Promise.all([
            ...ALL_STORES.map((store) => tx.objectStore(store).clear()),
            tx.done,
        ]);
    }

    /**
     * Write ``base`` (everything a load returned, as chunks) as the new base and
     * drop the changed rows that load read, except those written again since:
     * their records stay and keep overriding the base. A bootstrap or ``clear``
     * in between makes the base stale, so the compaction is dropped.
     */
    private async compact(
        base: readonly string[],
        changed: readonly StoredRow[],
        generation: number
    ): Promise<void> {
        const db = await this.open();
        // Checked again right before the transaction is created: writes issued
        // after it run after it, and writes issued before are in the touched set.
        if (generation !== this.generation) return;
        const tx = db.transaction(["chunks", "rows"], "readwrite");
        const chunks = tx.objectStore("chunks");
        const stored = tx.objectStore("rows");
        const work: Promise<unknown>[] = [chunks.clear()];
        base.forEach((json, index) => work.push(chunks.put(json, index)));
        for (const row of changed) {
            if (!this.touchedSinceLoad.has(rowId(row.table, row.key)))
                work.push(stored.delete([row.table, row.key]));
        }
        await Promise.all([...work, tx.done]);
    }

    /** Put new or changed pending mutations and delete the ones that left the list. */
    private writePending(
        store: {
            put(value: StoredPendingMutation, key: string): Promise<unknown>;
            delete(key: string): Promise<unknown>;
        },
        pending: readonly SyncPendingMutation[]
    ): Promise<unknown>[] {
        const stored = this.stored ?? new Map();
        const next = new Map<string, { order: number; json: string }>();
        const work: Promise<unknown>[] = [];
        for (const mutation of pending) {
            const json = JSON.stringify(mutation);
            const previous = stored.get(mutation.id);
            const order = previous?.order ?? this.nextOrder++;
            next.set(mutation.id, { order, json });
            if (previous?.json !== json)
                work.push(store.put({ order, mutation }, mutation.id));
        }
        for (const id of stored.keys()) {
            if (!next.has(id)) work.push(store.delete(id));
        }
        this.stored = next;
        return work;
    }

    private async readStoredPending(db: IDBPDatabase<SyncDB>): Promise<void> {
        this.remember(await db.getAll("pending"));
    }

    private remember(pending: readonly StoredPendingMutation[]): void {
        this.stored = new Map(
            pending.map((item) => [
                item.mutation.id,
                { order: item.order, json: JSON.stringify(item.mutation) },
            ])
        );
        this.nextOrder =
            pending.reduce((max, item) => Math.max(max, item.order), -1) + 1;
    }
}
