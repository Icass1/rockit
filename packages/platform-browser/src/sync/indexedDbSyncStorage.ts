import { syncStorageName } from "@rockit/shared/lib/sync/syncStorageName";
import type {
    SyncCacheEntry,
    SyncCacheWrite,
    SyncMeta,
    SyncPendingMutation,
    SyncStorage,
    SyncStorageSnapshot,
    SyncStorageWrite,
} from "@rockit/shared/lib/sync/syncTypes";
import { deleteDB, openDB, type DBSchema, type IDBPDatabase } from "idb";

interface StoredPendingMutation {
    /** Position in the pending list; mutations are only ever appended. */
    order: number;
    mutation: SyncPendingMutation;
}

interface SyncDB extends DBSchema {
    rows: {
        key: [string, string];
        value: { table: string; key: string; value: unknown };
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
 * remote-query cache.
 */
const DB_VERSION = 3;
const ALL_STORES = ["rows", "state", "pending", "cache"] as const;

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
 * Every write touches only the rows and pending mutations that changed. The
 * only full rewrite is ``replaceAll``, which a bootstrap asks for.
 */
export class IndexedDbSyncStorage implements SyncStorage {
    private db: Promise<IDBPDatabase<SyncDB>> | null = null;
    /** What the database holds for each pending mutation, to skip unchanged ones. */
    private stored: Map<string, { order: number; json: string }> | null = null;
    private nextOrder = 0;
    private markedCursor = false;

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
            },
        });
        this.db.catch(() => {
            this.db = null;
        });
        return this.db;
    }

    async load(): Promise<SyncStorageSnapshot> {
        const db = await this.open();
        const tx = db.transaction(["rows", "state", "pending"], "readonly");
        const [rows, meta, pending] = await Promise.all([
            tx.objectStore("rows").getAll(),
            tx.objectStore("state").get("meta") as Promise<
                SyncMeta | undefined
            >,
            tx.objectStore("pending").getAll(),
        ]);
        pending.sort((a, b) => a.order - b.order);
        this.remember(pending);
        const hasCursor = meta?.cursor !== null && meta?.cursor !== undefined;
        const evicted = !hasCursor && cursorMarker.get(this.name);
        if (evicted) cursorMarker.set(this.name, false);
        this.markedCursor = hasCursor;
        return {
            meta: meta ?? null,
            rows: rows.map((row) => [row.table, row.key, row.value]),
            pending: pending.map((item) => item.mutation),
            ...(evicted ? { evicted } : {}),
        };
    }

    async write(change: SyncStorageWrite): Promise<void> {
        const db = await this.open();
        if (change.pending && !this.stored) await this.readStoredPending(db);
        const tx = db.transaction(["rows", "state", "pending"], "readwrite");
        const rows = tx.objectStore("rows");
        const state = tx.objectStore("state");
        const work: Promise<unknown>[] = [];
        if (change.replaceAll) work.push(rows.clear());
        for (const [table, key, value] of change.puts)
            work.push(rows.put({ table, key, value }));
        for (const [table, key] of change.deletes)
            work.push(rows.delete([table, key]));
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
        const db = this.db;
        this.db = null;
        if (db) (await db).close();
    }

    /** Remove the data; a database that no longer opens is deleted instead. */
    async clear(): Promise<void> {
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
