import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SqliteSyncStorage } from "../../../apps/mobile/lib/storage/sqliteSyncStorage";
import { NodeSqliteDatabase } from "../fixtures/nodeSqliteDatabase";
import { describeSyncStorageContract } from "../fixtures/syncStorageContract";

function storageOver(db: NodeSqliteDatabase): SqliteSyncStorage {
    return new SqliteSyncStorage(async () => db);
}

const directory = mkdtempSync(join(tmpdir(), "rockit-sync-sqlite-"));
let database = 0;
let path = "";

describeSyncStorageContract("SQLite", {
    create: () => {
        database += 1;
        path = join(directory, `contract-${database}.db`);
        return storageOver(new NodeSqliteDatabase(path));
    },
    reopen: () => storageOver(new NodeSqliteDatabase(path)),
});

describe("SqliteSyncStorage", () => {
    it("runs each write in one transaction", async () => {
        const db = new NodeSqliteDatabase();
        const storage = storageOver(db);
        await storage.write({
            replaceAll: true,
            puts: Array.from({ length: 100 }, (_, i) => ["media", `s${i}`, i]),
            deletes: [],
            meta: { cursor: 1, schemaVersion: 1, subscriptions: [] },
            pending: [{ id: "m1", name: "x", args: {}, ackCursor: null }],
        });
        expect(db.transactions).toBe(1);
    });

    it("keeps none of a batch that fails part way", async () => {
        const db = new NodeSqliteDatabase();
        const storage = storageOver(db);
        const meta = { cursor: 1, schemaVersion: 1, subscriptions: [] };
        await storage.write({ puts: [["media", "s0", 0]], deletes: [], meta });

        let statements = 0;
        db.beforeStatement = (source) => {
            if (
                source.startsWith("INSERT INTO sync_rows") &&
                ++statements === 3
            )
                throw new Error("disk I/O error");
        };
        await expect(
            storage.write({
                puts: Array.from({ length: 10 }, (_, i) => [
                    "media",
                    `n${i}`,
                    i,
                ]),
                deletes: [["media", "s0"]],
                meta: { ...meta, cursor: 2 },
            })
        ).rejects.toThrow("disk I/O error");

        db.beforeStatement = () => undefined;
        const snapshot = await storage.load();
        expect(snapshot.rows).toEqual([["media", "s0", 0]]);
        expect(snapshot.meta?.cursor).toBe(1);
    });
});
