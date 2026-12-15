import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IndexedDbSyncStorage } from "../../../packages/platform-browser/src/sync/indexedDbSyncStorage";
import { syncStorageName } from "../../../packages/shared/src/lib/sync/syncStorageName";
import type { SyncPendingMutation } from "../../../packages/shared/src/lib/sync/syncTypes";
import { describeSyncStorageContract } from "../fixtures/syncStorageContract";

let database = 0;
let name = "";

function nextName(): string {
    database += 1;
    name = `rockit-sync-test-${database}`;
    return name;
}

describeSyncStorageContract("IndexedDB", {
    create: () => new IndexedDbSyncStorage(nextName()),
    reopen: () => new IndexedDbSyncStorage(name),
});

function mutation(id: string, ackCursor: number | null = null) {
    return { id, name: "playlist.rename", args: { id }, ackCursor };
}

/** The layout before pending mutations moved to their own store. */
function createVersionOneDatabase(
    databaseName: string,
    pending: SyncPendingMutation[]
): Promise<void> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(databaseName, 1);
        request.onupgradeneeded = () => {
            const db = request.result;
            db.createObjectStore("rows", { keyPath: ["table", "key"] });
            const state = db.createObjectStore("state");
            state.put(pending, "pending");
            state.put(
                { cursor: 7, schemaVersion: 1, subscriptions: [] },
                "meta"
            );
            request.transaction
                ?.objectStore("rows")
                .put({ table: "media", key: "s1", value: 1 });
        };
        request.onsuccess = () => {
            request.result.close();
            resolve();
        };
        request.onerror = () => reject(request.error);
    });
}

describe("IndexedDbSyncStorage", () => {
    afterEach(() => vi.restoreAllMocks());

    it("writes only the pending mutations that changed", async () => {
        const storage = new IndexedDbSyncStorage(nextName());
        await storage.write({
            puts: [],
            deletes: [],
            pending: [mutation("a"), mutation("b")],
        });
        const put = vi.spyOn(IDBObjectStore.prototype, "put");
        const remove = vi.spyOn(IDBObjectStore.prototype, "delete");
        await storage.write({
            puts: [],
            deletes: [],
            pending: [mutation("b", 4), mutation("c")],
        });
        expect(put).toHaveBeenCalledTimes(2);
        expect(remove).toHaveBeenCalledTimes(1);
        expect((await storage.load()).pending).toEqual([
            mutation("b", 4),
            mutation("c"),
        ]);
    });

    it("writes only the rows a change touches", async () => {
        const storage = new IndexedDbSyncStorage(nextName());
        await storage.write({
            replaceAll: true,
            puts: Array.from({ length: 50 }, (_, i) => ["media", `s${i}`, i]),
            deletes: [],
        });
        const put = vi.spyOn(IDBObjectStore.prototype, "put");
        await storage.write({ puts: [["media", "s3", 30]], deletes: [] });
        expect(put).toHaveBeenCalledTimes(1);
    });

    it("keeps the pending order after a fresh instance appends", async () => {
        const first = new IndexedDbSyncStorage(nextName());
        await first.write({
            puts: [],
            deletes: [],
            pending: [mutation("z"), mutation("a")],
        });
        const second = new IndexedDbSyncStorage(name);
        await second.write({
            puts: [],
            deletes: [],
            pending: [mutation("a"), mutation("m")],
        });
        expect((await second.load()).pending.map((m) => m.id)).toEqual([
            "a",
            "m",
        ]);
    });

    it("moves pending mutations out of a version 1 database", async () => {
        const legacy: SyncPendingMutation[] = [mutation("x"), mutation("y")];
        await createVersionOneDatabase(nextName(), legacy);

        const snapshot = await new IndexedDbSyncStorage(name).load();
        expect(snapshot.pending).toEqual(legacy);
        expect(snapshot.meta?.cursor).toBe(7);
        expect(snapshot.rows).toEqual([["media", "s1", 1]]);
    });

    it("adds the cache store to an older database", async () => {
        await createVersionOneDatabase(nextName(), []);
        const storage = new IndexedDbSyncStorage(name);
        const entry = { key: "q", value: 1, updatedAt: 2 };
        await storage.writeCache({ puts: [entry], deletes: [] });
        expect(await storage.loadCache()).toEqual([entry]);
        expect((await storage.load()).rows).toEqual([["media", "s1", 1]]);
    });

    it("keeps each account in its own database", async () => {
        expect(syncStorageName("user-a")).not.toBe(syncStorageName("user-b"));
        expect(() => syncStorageName("")).toThrow();
        const a = IndexedDbSyncStorage.forUser("user-a");
        const b = IndexedDbSyncStorage.forUser("user-b");
        await a.write({ puts: [["media", "s1", "a"]], deletes: [] });
        expect((await b.load()).rows).toEqual([]);
        expect(
            (await IndexedDbSyncStorage.forUser("user-a").load()).rows
        ).toEqual([["media", "s1", "a"]]);
    });

    it("asks the browser to persist the data", async () => {
        const persist = vi.fn(async () => true);
        const persisted = vi.fn(async () => false);
        vi.stubGlobal("navigator", { storage: { persist, persisted } });
        try {
            expect(await new IndexedDbSyncStorage(nextName()).persist()).toBe(
                true
            );
            expect(persist).toHaveBeenCalledTimes(1);
            persisted.mockResolvedValue(true);
            expect(await new IndexedDbSyncStorage(nextName()).persist()).toBe(
                true
            );
            expect(persist).toHaveBeenCalledTimes(1);
            persist.mockRejectedValue(new Error("denied"));
            persisted.mockResolvedValue(false);
            expect(await new IndexedDbSyncStorage(nextName()).persist()).toBe(
                false
            );
        } finally {
            vi.unstubAllGlobals();
        }
    });

    describe("eviction", () => {
        const META = { cursor: 9, schemaVersion: 1, subscriptions: [] };

        beforeEach(() => {
            const values = new Map<string, string>();
            vi.stubGlobal("localStorage", {
                getItem: (key: string) => values.get(key) ?? null,
                setItem: (key: string, value: string) => values.set(key, value),
                removeItem: (key: string) => values.delete(key),
            });
        });
        afterEach(() => vi.unstubAllGlobals());

        function deleteDatabase(databaseName: string): Promise<void> {
            return new Promise((resolve, reject) => {
                const request = indexedDB.deleteDatabase(databaseName);
                request.onsuccess = () => resolve();
                request.onerror = () => reject(request.error);
            });
        }

        it("reports a database that vanished while holding a cursor", async () => {
            const storage = new IndexedDbSyncStorage(nextName());
            await storage.write({
                puts: [["media", "s1", 1]],
                deletes: [],
                meta: META,
            });
            await storage.close();
            await deleteDatabase(name);

            const after = new IndexedDbSyncStorage(name);
            expect(await after.load()).toEqual({
                meta: null,
                rows: [],
                pending: [],
                evicted: true,
            });
            expect((await after.load()).evicted).toBeUndefined();
        });

        it("does not report a first start or a sign-out as an eviction", async () => {
            const storage = new IndexedDbSyncStorage(nextName());
            expect((await storage.load()).evicted).toBeUndefined();
            await storage.write({ puts: [], deletes: [], meta: META });
            await storage.clear();
            expect((await storage.load()).evicted).toBeUndefined();
        });
    });
});
