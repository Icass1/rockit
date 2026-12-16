import type {
    SyncCacheEntry,
    SyncCacheWrite,
    SyncMeta,
    SyncPendingMutation,
    SyncStorage,
    SyncStorageSnapshot,
    SyncStorageWrite,
} from "@rockit/shared/models/interfaces/syncEngine";
import type {
    SyncSqliteConnection,
    SyncSqliteDatabase,
} from "@/models/interfaces/syncSqlite";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sync_rows (
    tbl TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (tbl, key)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sync_state (
    name TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sync_pending (
    id TEXT PRIMARY KEY NOT NULL,
    position INTEGER NOT NULL,
    value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sync_cache (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
) WITHOUT ROWID;
`;

const PUT_CACHE =
    "INSERT INTO sync_cache (key, value, updated_at) VALUES (?, ?, ?) " +
    "ON CONFLICT (key) DO UPDATE SET value = excluded.value, " +
    "updated_at = excluded.updated_at";

const PUT_ROW =
    "INSERT INTO sync_rows (tbl, key, value) VALUES (?, ?, ?) " +
    "ON CONFLICT (tbl, key) DO UPDATE SET value = excluded.value";
const DELETE_ROW = "DELETE FROM sync_rows WHERE tbl = ? AND key = ?";
const PUT_PENDING =
    "INSERT INTO sync_pending (id, position, value) VALUES (?, ?, ?) " +
    "ON CONFLICT (id) DO UPDATE SET value = excluded.value " +
    "WHERE value <> excluded.value";

interface RowRecord {
    tbl: string;
    key: string;
    value: string;
}

/** Runs one prepared statement for many parameter lists, then releases it. */
async function executeMany(
    txn: SyncSqliteConnection,
    source: string,
    params: (string | number | null)[][]
): Promise<void> {
    if (params.length === 0) return;
    const statement = await txn.prepareAsync(source);
    try {
        for (const values of params) await statement.executeAsync(values);
    } finally {
        await statement.finalizeAsync();
    }
}

/**
 * Stores one user's synced data in a SQLite database, for the native app.
 *
 * Rows live in one table keyed by ``(table, key)``; meta and pending mutations
 * live beside them. Each write runs in one exclusive transaction, so a crash
 * keeps either all of a batch or none of it.
 */
export class SqliteSyncStorage implements SyncStorage {
    private ready: Promise<SyncSqliteDatabase> | null = null;

    /** ``open`` returns the user's database; it runs once, on first use. */
    constructor(private readonly open: () => Promise<SyncSqliteDatabase>) {}

    private database(): Promise<SyncSqliteDatabase> {
        this.ready ??= this.open().then(async (db) => {
            await db.execAsync(SCHEMA);
            return db;
        });
        this.ready.catch(() => {
            this.ready = null;
        });
        return this.ready;
    }

    async load(): Promise<SyncStorageSnapshot> {
        const db = await this.database();
        const [rows, state, pending] = await Promise.all([
            db.getAllAsync<RowRecord>(
                "SELECT tbl, key, value FROM sync_rows",
                []
            ),
            db.getAllAsync<{ value: string }>(
                "SELECT value FROM sync_state WHERE name = 'meta'",
                []
            ),
            db.getAllAsync<{ value: string }>(
                "SELECT value FROM sync_pending ORDER BY position",
                []
            ),
        ]);
        return {
            meta: state[0] ? (JSON.parse(state[0].value) as SyncMeta) : null,
            rows: rows.map((row) => [
                row.tbl,
                row.key,
                JSON.parse(row.value) as unknown,
            ]),
            pending: pending.map(
                (row) => JSON.parse(row.value) as SyncPendingMutation
            ),
        };
    }

    async write(change: SyncStorageWrite): Promise<void> {
        const db = await this.database();
        await db.withExclusiveTransactionAsync(async (txn) => {
            if (change.replaceAll) await txn.execAsync("DELETE FROM sync_rows");
            await executeMany(
                txn,
                PUT_ROW,
                change.puts.map(([table, key, value]) => [
                    table,
                    key,
                    JSON.stringify(value),
                ])
            );
            await executeMany(
                txn,
                DELETE_ROW,
                change.deletes.map(([table, key]) => [table, key])
            );
            if (change.meta)
                await txn.runAsync(
                    "INSERT INTO sync_state (name, value) VALUES ('meta', ?) " +
                        "ON CONFLICT (name) DO UPDATE SET value = excluded.value",
                    [JSON.stringify(change.meta)]
                );
            if (change.pending) await this.writePending(txn, change.pending);
        });
    }

    async loadCache(): Promise<SyncCacheEntry[]> {
        const db = await this.database();
        const rows = await db.getAllAsync<{
            key: string;
            value: string;
            updated_at: number;
        }>("SELECT key, value, updated_at FROM sync_cache", []);
        return rows.map((row) => ({
            key: row.key,
            value: JSON.parse(row.value) as unknown,
            updatedAt: row.updated_at,
        }));
    }

    async writeCache(change: SyncCacheWrite): Promise<void> {
        const db = await this.database();
        await db.withExclusiveTransactionAsync(async (txn) => {
            await executeMany(
                txn,
                PUT_CACHE,
                change.puts.map((entry) => [
                    entry.key,
                    JSON.stringify(entry.value),
                    entry.updatedAt,
                ])
            );
            await executeMany(
                txn,
                "DELETE FROM sync_cache WHERE key = ?",
                change.deletes.map((key) => [key])
            );
        });
    }

    async clear(): Promise<void> {
        const db = await this.database();
        await db.withExclusiveTransactionAsync(async (txn) => {
            await txn.execAsync(
                "DELETE FROM sync_rows; DELETE FROM sync_state; " +
                    "DELETE FROM sync_pending; DELETE FROM sync_cache;"
            );
        });
    }

    /** Keep each mutation's position; write only new or changed ones. */
    private async writePending(
        txn: SyncSqliteConnection,
        pending: readonly SyncPendingMutation[]
    ): Promise<void> {
        const ids = pending.map((mutation) => mutation.id);
        await txn.runAsync(
            `DELETE FROM sync_pending WHERE id NOT IN (${ids.map(() => "?").join(", ")})`,
            ids
        );
        const [{ next }] = await txn.getAllAsync<{ next: number }>(
            "SELECT COALESCE(MAX(position), -1) + 1 AS next FROM sync_pending",
            []
        );
        await executeMany(
            txn,
            PUT_PENDING,
            pending.map((mutation, index) => [
                mutation.id,
                next + index,
                JSON.stringify(mutation),
            ])
        );
    }
}
