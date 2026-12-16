import { syncStorageName } from "@rockit/shared/lib/sync/engine/syncStorageName";
import type { SyncStorage } from "@rockit/shared/models/interfaces/syncEngine";
import { openDatabaseAsync } from "expo-sqlite";
import { SqliteSyncStorage } from "@/lib/storage/sqliteSyncStorage";

/** One SQLite database per account, so accounts never share data. */
export function createSyncStorage(userPublicId: string): SyncStorage {
    const name = `${syncStorageName(userPublicId)}.db`;
    return new SqliteSyncStorage(async () => {
        const db = await openDatabaseAsync(name);
        await db.execAsync("PRAGMA journal_mode = WAL;");
        return db;
    });
}
