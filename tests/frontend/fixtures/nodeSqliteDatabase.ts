import { DatabaseSync } from "node:sqlite";
import type {
    SyncSqliteConnection,
    SyncSqliteDatabase,
    SyncSqliteStatement,
    SyncSqliteValue,
} from "../../../apps/mobile/models/interfaces/syncSqlite";

/**
 * The expo-sqlite surface the sync storage uses, backed by Node's built-in
 * SQLite, so the native adapter runs under the unit tests.
 */
export class NodeSqliteDatabase implements SyncSqliteDatabase {
    readonly db: DatabaseSync;
    transactions = 0;
    /** Called before every statement; throw from it to simulate a crash. */
    beforeStatement: (source: string) => void = () => undefined;
    private lock: Promise<void> = Promise.resolve();

    constructor(path = ":memory:") {
        this.db = new DatabaseSync(path);
    }

    async execAsync(source: string): Promise<void> {
        this.beforeStatement(source);
        this.db.exec(source);
    }

    async runAsync(source: string, params: SyncSqliteValue[]): Promise<void> {
        this.beforeStatement(source);
        this.db.prepare(source).run(...params);
    }

    async getAllAsync<T>(
        source: string,
        params: SyncSqliteValue[]
    ): Promise<T[]> {
        return this.db.prepare(source).all(...params) as T[];
    }

    async prepareAsync(source: string): Promise<SyncSqliteStatement> {
        const statement = this.db.prepare(source);
        return {
            executeAsync: async (params) => {
                this.beforeStatement(source);
                statement.run(...params);
            },
            finalizeAsync: async () => undefined,
        };
    }

    async withExclusiveTransactionAsync(
        task: (txn: SyncSqliteConnection) => Promise<void>
    ): Promise<void> {
        const previous = this.lock;
        let release = () => undefined as void;
        this.lock = new Promise((resolve) => (release = resolve));
        await previous;
        try {
            this.transactions += 1;
            this.db.exec("BEGIN EXCLUSIVE");
            try {
                await task(this);
                this.db.exec("COMMIT");
            } catch (error) {
                this.db.exec("ROLLBACK");
                throw error;
            }
        } finally {
            release();
        }
    }

    close(): void {
        this.db.close();
    }
}
