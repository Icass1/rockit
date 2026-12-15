import type {
    SyncMeta,
    SyncPendingMutation,
    SyncStorage,
    SyncStorageSnapshot,
    SyncStorageWrite,
} from "@rockit/shared/lib/sync/syncTypes";
import { openDB, type DBSchema, type IDBPDatabase } from "idb";

interface SyncDB extends DBSchema {
    rows: {
        key: [string, string];
        value: { table: string; key: string; value: unknown };
    };
    state: {
        key: "meta" | "pending";
        value: SyncMeta | SyncPendingMutation[];
    };
}

const DB_VERSION = 1;

/** Stores one user's synced data in its own IndexedDB database. */
export class IndexedDbSyncStorage implements SyncStorage {
    private db: Promise<IDBPDatabase<SyncDB>> | null = null;

    /** ``name`` should identify the user, so accounts never share data. */
    constructor(private readonly name: string) {}

    private open(): Promise<IDBPDatabase<SyncDB>> {
        this.db ??= openDB<SyncDB>(this.name, DB_VERSION, {
            upgrade(db) {
                db.createObjectStore("rows", { keyPath: ["table", "key"] });
                db.createObjectStore("state");
            },
        });
        return this.db;
    }

    async load(): Promise<SyncStorageSnapshot> {
        const db = await this.open();
        const tx = db.transaction(["rows", "state"], "readonly");
        const [rows, meta, pending] = await Promise.all([
            tx.objectStore("rows").getAll(),
            tx.objectStore("state").get("meta"),
            tx.objectStore("state").get("pending"),
        ]);
        return {
            meta: (meta as SyncMeta | undefined) ?? null,
            rows: rows.map((row) => [row.table, row.key, row.value]),
            pending: (pending as SyncPendingMutation[] | undefined) ?? [],
        };
    }

    async write(change: SyncStorageWrite): Promise<void> {
        const db = await this.open();
        const tx = db.transaction(["rows", "state"], "readwrite");
        const rows = tx.objectStore("rows");
        const state = tx.objectStore("state");
        const work: Promise<unknown>[] = [];
        if (change.replaceAll) work.push(rows.clear());
        for (const [table, key, value] of change.puts)
            work.push(rows.put({ table, key, value }));
        for (const [table, key] of change.deletes)
            work.push(rows.delete([table, key]));
        if (change.meta) work.push(state.put(change.meta, "meta"));
        if (change.pending) work.push(state.put(change.pending, "pending"));
        await Promise.all([...work, tx.done]);
    }

    async clear(): Promise<void> {
        const db = await this.open();
        const tx = db.transaction(["rows", "state"], "readwrite");
        await Promise.all([
            tx.objectStore("rows").clear(),
            tx.objectStore("state").clear(),
            tx.done,
        ]);
    }
}
