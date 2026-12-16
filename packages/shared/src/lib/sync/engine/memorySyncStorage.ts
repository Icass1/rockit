import type {
    SyncCacheEntry,
    SyncCacheWrite,
    SyncMeta,
    SyncPendingMutation,
    SyncStorage,
    SyncStorageSnapshot,
    SyncStorageWrite,
} from "@/models/interfaces/syncEngine";

/**
 * Keeps synced data in memory only; for tests and runtimes without storage.
 * Values are copied in and out, as a durable store would, so callers never
 * share objects with it.
 */
export class MemorySyncStorage implements SyncStorage {
    private rows = new Map<string, [string, string, unknown]>();
    private meta: SyncMeta | null = null;
    private pending: SyncPendingMutation[] = [];
    private cache = new Map<string, SyncCacheEntry>();

    async load(): Promise<SyncStorageSnapshot> {
        return {
            meta: structuredClone(this.meta),
            rows: structuredClone([...this.rows.values()]),
            pending: structuredClone(this.pending),
        };
    }

    async write(change: SyncStorageWrite): Promise<void> {
        if (change.replaceAll) this.rows.clear();
        for (const [table, key, value] of change.puts)
            this.rows.set(`${table}\u0000${key}`, [
                table,
                key,
                structuredClone(value),
            ]);
        for (const [table, key] of change.deletes)
            this.rows.delete(`${table}\u0000${key}`);
        if (change.meta) this.meta = structuredClone(change.meta);
        if (change.pending) this.pending = structuredClone(change.pending);
    }

    async loadCache(): Promise<SyncCacheEntry[]> {
        return structuredClone([...this.cache.values()]);
    }

    async writeCache(change: SyncCacheWrite): Promise<void> {
        for (const entry of change.puts)
            this.cache.set(entry.key, structuredClone(entry));
        for (const key of change.deletes) this.cache.delete(key);
    }

    async clear(): Promise<void> {
        this.cache.clear();
        this.rows.clear();
        this.meta = null;
        this.pending = [];
    }
}
