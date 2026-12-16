import { beforeEach, describe, expect, it } from "vitest";
import type {
    SyncMeta,
    SyncPendingMutation,
    SyncStorage,
    SyncStorageSnapshot,
} from "../../../packages/shared/src/models/interfaces/syncEngine";
import type { SyncStoredRow } from "../../../packages/shared/src/models/types/syncEngine";

/** Creates storage for one contract test; ``reopen`` reads the same data back. */
export interface SyncStorageContractTarget {
    create(): Promise<SyncStorage> | SyncStorage;
    /** A new instance over the same durable data, for adapters that persist. */
    reopen?(): Promise<SyncStorage> | SyncStorage;
}

const META: SyncMeta = {
    cursor: 12,
    schemaVersion: 3,
    subscriptions: ["album-1"],
};

const PENDING: SyncPendingMutation[] = [
    {
        id: "m1",
        name: "playlist.rename",
        args: { playlistId: "pl1", name: "Road trip" },
        ackCursor: null,
    },
    {
        id: "m2",
        name: "playlist.addMedia",
        args: { playlistId: "pl1", mediaIds: ["s1", "s2"] },
        ackCursor: 11,
    },
];

function sortedRows(snapshot: SyncStorageSnapshot): SyncStoredRow[] {
    return [...snapshot.rows].sort(([ta, ka], [tb, kb]) =>
        ta === tb ? ka.localeCompare(kb) : ta.localeCompare(tb)
    );
}

/**
 * The behavior every ``SyncStorage`` must have. ``SyncClient`` relies on all of
 * it, so a new adapter is ready once it passes this suite.
 */
export function describeSyncStorageContract(
    name: string,
    target: SyncStorageContractTarget
): void {
    describe(`SyncStorage contract: ${name}`, () => {
        let storage: SyncStorage;

        beforeEach(async () => {
            storage = await target.create();
        });

        it("starts empty", async () => {
            expect(await storage.load()).toEqual({
                meta: null,
                rows: [],
                pending: [],
            });
        });

        it("stores rows, meta and pending mutations", async () => {
            await storage.write({
                puts: [
                    ["media", "s1", { name: "One", tags: ["a"], year: null }],
                    ["media", "s2", { name: "Two" }],
                ],
                deletes: [],
                meta: META,
                pending: PENDING,
            });
            const snapshot = await storage.load();
            expect(snapshot.meta).toEqual(META);
            expect(snapshot.pending).toEqual(PENDING);
            expect(sortedRows(snapshot)).toEqual([
                ["media", "s1", { name: "One", tags: ["a"], year: null }],
                ["media", "s2", { name: "Two" }],
            ]);
        });

        it("keys rows by table and key together", async () => {
            await storage.write({
                puts: [
                    ["collections", "x", { kind: "collection" }],
                    ["media", "x", { kind: "media" }],
                ],
                deletes: [],
            });
            await storage.write({ puts: [], deletes: [["media", "x"]] });
            expect((await storage.load()).rows).toEqual([
                ["collections", "x", { kind: "collection" }],
            ]);
        });

        it("overwrites a row put twice", async () => {
            await storage.write({ puts: [["media", "s1", 1]], deletes: [] });
            await storage.write({ puts: [["media", "s1", 2]], deletes: [] });
            expect((await storage.load()).rows).toEqual([["media", "s1", 2]]);
        });

        it("ignores deletes of rows it does not hold", async () => {
            await storage.write({ puts: [["media", "s1", 1]], deletes: [] });
            await storage.write({ puts: [], deletes: [["media", "missing"]] });
            expect((await storage.load()).rows).toEqual([["media", "s1", 1]]);
        });

        it("keeps meta and pending when a write leaves them out", async () => {
            await storage.write({
                puts: [],
                deletes: [],
                meta: META,
                pending: PENDING,
            });
            await storage.write({ puts: [["media", "s1", 1]], deletes: [] });
            const snapshot = await storage.load();
            expect(snapshot.meta).toEqual(META);
            expect(snapshot.pending).toEqual(PENDING);
        });

        it("replaces pending mutations as a whole", async () => {
            await storage.write({ puts: [], deletes: [], pending: PENDING });
            await storage.write({
                puts: [],
                deletes: [],
                pending: [{ ...PENDING[1], ackCursor: 14 }],
            });
            expect((await storage.load()).pending).toEqual([
                { ...PENDING[1], ackCursor: 14 },
            ]);
            await storage.write({ puts: [], deletes: [], pending: [] });
            expect((await storage.load()).pending).toEqual([]);
        });

        it("keeps pending mutations in their order", async () => {
            const many = Array.from({ length: 12 }, (_, index) => ({
                id: `z${11 - index}`,
                name: "playlist.rename",
                args: { name: `${index}` },
                ackCursor: null,
            }));
            await storage.write({ puts: [], deletes: [], pending: many });
            expect((await storage.load()).pending.map((m) => m.id)).toEqual(
                many.map((m) => m.id)
            );
        });

        it("keeps the order as mutations leave the front and join the end", async () => {
            const make = (id: string) => ({
                id,
                name: "playlist.rename",
                args: { id },
                ackCursor: null,
            });
            await storage.write({
                puts: [],
                deletes: [],
                pending: [make("c"), make("a"), make("b")],
            });
            await storage.write({
                puts: [],
                deletes: [],
                pending: [make("a"), make("b"), make("0")],
            });
            await storage.write({
                puts: [],
                deletes: [],
                pending: [make("b"), make("0"), make("z")],
            });
            expect((await storage.load()).pending.map((m) => m.id)).toEqual([
                "b",
                "0",
                "z",
            ]);
        });

        it("removes every earlier row on replaceAll", async () => {
            await storage.write({
                puts: [
                    ["media", "s1", 1],
                    ["library", "l1", 1],
                ],
                deletes: [],
                meta: META,
            });
            await storage.write({
                replaceAll: true,
                puts: [["media", "s2", 2]],
                deletes: [],
                meta: { ...META, cursor: 40 },
            });
            const snapshot = await storage.load();
            expect(snapshot.rows).toEqual([["media", "s2", 2]]);
            expect(snapshot.meta?.cursor).toBe(40);
        });

        it("returns copies the caller cannot change", async () => {
            await storage.write({
                puts: [["media", "s1", { name: "One" }]],
                deletes: [],
                pending: PENDING,
            });
            const first = await storage.load();
            (first.rows[0][2] as { name: string }).name = "Changed";
            (first.pending[0].args as { name: string }).name = "Changed";
            const second = await storage.load();
            expect(second.rows[0][2]).toEqual({ name: "One" });
            expect(second.pending).toEqual(PENDING);
        });

        it("is not changed by later edits to written values", async () => {
            const value = { name: "One" };
            const pending = structuredClone(PENDING);
            await storage.write({
                puts: [["media", "s1", value]],
                deletes: [],
                pending,
            });
            value.name = "Changed";
            pending[0].name = "changed";
            const snapshot = await storage.load();
            expect(snapshot.rows[0][2]).toEqual({ name: "One" });
            expect(snapshot.pending).toEqual(PENDING);
        });

        it("clears everything", async () => {
            await storage.write({
                puts: [["media", "s1", 1]],
                deletes: [],
                meta: META,
                pending: PENDING,
            });
            await storage.clear();
            expect(await storage.load()).toEqual({
                meta: null,
                rows: [],
                pending: [],
            });
        });

        it("applies writes in the order they are issued", async () => {
            const writes = Array.from({ length: 20 }, (_, index) =>
                storage.write({
                    puts: [["media", "s1", index]],
                    deletes: [],
                    meta: { ...META, cursor: index },
                })
            );
            await Promise.all(writes);
            const snapshot = await storage.load();
            expect(snapshot.rows).toEqual([["media", "s1", 19]]);
            expect(snapshot.meta?.cursor).toBe(19);
        });

        it("holds a large batch", async () => {
            const puts: SyncStoredRow[] = Array.from(
                { length: 5000 },
                (_, index) => ["media", `s${index}`, { index }]
            );
            await storage.write({ replaceAll: true, puts, deletes: [] });
            expect((await storage.load()).rows).toHaveLength(5000);
        });

        it("starts with an empty cache", async () => {
            expect(await storage.loadCache()).toEqual([]);
        });

        it("stores, overwrites and deletes cache entries", async () => {
            await storage.writeCache({
                puts: [
                    { key: "a", value: { n: 1 }, updatedAt: 10 },
                    { key: "b", value: [1, 2], updatedAt: 11 },
                ],
                deletes: [],
            });
            await storage.writeCache({
                puts: [{ key: "a", value: { n: 2 }, updatedAt: 12 }],
                deletes: ["b", "missing"],
            });
            expect(await storage.loadCache()).toEqual([
                { key: "a", value: { n: 2 }, updatedAt: 12 },
            ]);
        });

        it("keeps the cache on replaceAll and removes it on clear", async () => {
            const entry = { key: "a", value: "cached", updatedAt: 1 };
            await storage.writeCache({ puts: [entry], deletes: [] });
            await storage.write({
                replaceAll: true,
                puts: [["media", "s1", 1]],
                deletes: [],
            });
            expect(await storage.loadCache()).toEqual([entry]);
            await storage.clear();
            expect(await storage.loadCache()).toEqual([]);
        });

        if (target.reopen) {
            const reopen = target.reopen;
            it("keeps the cache across instances", async () => {
                const entry = { key: "q", value: { x: [1] }, updatedAt: 5 };
                await storage.writeCache({ puts: [entry], deletes: [] });
                const again = await reopen();
                expect(await again.loadCache()).toEqual([entry]);
            });

            it("keeps data across instances", async () => {
                await storage.write({
                    puts: [["media", "s1", { name: "One" }]],
                    deletes: [],
                    meta: META,
                    pending: PENDING,
                });
                const again = await reopen();
                const snapshot = await again.load();
                expect(snapshot.meta).toEqual(META);
                expect(snapshot.pending).toEqual(PENDING);
                expect(snapshot.rows).toEqual([
                    ["media", "s1", { name: "One" }],
                ]);
            });
        }
    });
}
