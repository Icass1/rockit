/** A value SQLite can bind to a statement parameter. */
export type SyncSqliteValue = string | number | null;

/** The part of an expo-sqlite connection the sync storage uses. */
export interface SyncSqliteConnection {
    execAsync(source: string): Promise<void>;
    runAsync(source: string, params: SyncSqliteValue[]): Promise<unknown>;
    getAllAsync<T>(source: string, params: SyncSqliteValue[]): Promise<T[]>;
    prepareAsync(source: string): Promise<SyncSqliteStatement>;
}

export interface SyncSqliteStatement {
    executeAsync(params: SyncSqliteValue[]): Promise<unknown>;
    finalizeAsync(): Promise<void>;
}

/** An open database; writes run inside one exclusive transaction each. */
export interface SyncSqliteDatabase extends SyncSqliteConnection {
    withExclusiveTransactionAsync(
        task: (txn: SyncSqliteConnection) => Promise<void>
    ): Promise<void>;
}
