import { describe, expect, it, vi } from "vitest";
import {
    defineSyncMutation,
    defineSyncTable,
    syncIndexName,
} from "../../../packages/shared/src/lib/sync/engine/syncDefinitions";
import { SyncStore } from "../../../packages/shared/src/lib/sync/engine/syncStore";
import type {
    SyncChangeSet,
    SyncMutation,
} from "../../../packages/shared/src/models/interfaces/syncEngine";

const rename = defineSyncMutation<{ key: string; name: string }>({
    name: "rename",
    apply: (tx, args) => {
        const row = tx.get<{ name: string }>("items", args.key);
        if (row) tx.put("items", args.key, { ...row, name: args.name });
    },
});
const remove = defineSyncMutation<{ key: string }>({
    name: "remove",
    apply: (tx, args) => tx.delete("items", args.key),
});

function createStore(...mutations: SyncMutation[]) {
    const store = new SyncStore(
        new Map([rename, remove, ...mutations].map((m) => [m.name, m]))
    );
    const batches: SyncChangeSet[] = [];
    store.subscribe((changes) => batches.push(changes));
    return { store, batches };
}

const touched = (changes: SyncChangeSet) =>
    Object.fromEntries(
        [...changes.rows].map(([table, keys]) => [table, [...keys].sort()])
    );

const pending = (id: string, name: string, args: unknown) => ({
    id,
    name,
    args,
    ackCursor: null,
});

describe("SyncStore change sets", () => {
    it("reports each row a server batch changes", () => {
        const { store, batches } = createStore();
        store.applyConfirmed([
            { table: "items", key: "a", value: { name: "A" } },
            { table: "items", key: "b", value: { name: "B" } },
            { table: "other", key: "a", value: 1 },
        ]);
        store.applyConfirmed([{ table: "items", key: "b", value: null }]);
        expect(batches.map(touched)).toEqual([
            { items: ["a", "b"], other: ["a"] },
            { items: ["b"] },
        ]);
    });

    it("stays silent when a batch changes nothing visible", () => {
        const { store, batches } = createStore();
        const row = { name: "A" };
        store.applyConfirmed([{ table: "items", key: "a", value: row }]);
        store.applyConfirmed([
            { table: "items", key: "a", value: row },
            { table: "items", key: "missing", value: null },
        ]);
        expect(batches).toHaveLength(1);
    });

    it("hides server writes under a pending mutation until it settles", () => {
        const { store, batches } = createStore();
        store.applyConfirmed([
            { table: "items", key: "a", value: { name: "A" } },
        ]);
        store.replay([pending("m1", "remove", { key: "a" })]);
        expect(touched(batches[1])).toEqual({ items: ["a"] });

        const changes = store.applyConfirmed([
            { table: "items", key: "a", value: { name: "Server" } },
        ]);
        expect(changes.rows.size).toBe(0);
        expect(batches).toHaveLength(2);

        store.replay([]);
        expect(touched(batches[2])).toEqual({ items: ["a"] });
        expect(store.get("items", "a")).toEqual({ name: "Server" });
    });

    it("reports only the rows a replay changes", () => {
        const { store, batches } = createStore();
        store.applyConfirmed([
            { table: "items", key: "a", value: { name: "A" } },
            { table: "items", key: "b", value: { name: "B" } },
        ]);
        store.replay([pending("m1", "rename", { key: "a", name: "A2" })]);
        expect(touched(batches[1])).toEqual({ items: ["a"] });
    });

    it("marks a full replacement as touching everything", () => {
        const { store, batches } = createStore();
        store.replaceConfirmed([["items", "a", { name: "A" }]]);
        expect(batches[0]).toMatchObject({ full: true });
        expect(store.list("items")).toEqual([{ name: "A" }]);
    });

    it("rebuilds a table list only after that table changes", () => {
        const { store } = createStore();
        store.applyConfirmed([
            { table: "items", key: "a", value: 1 },
            { table: "other", key: "x", value: 2 },
        ]);
        const items = store.list("items");
        store.applyConfirmed([{ table: "other", key: "y", value: 3 }]);
        expect(store.list("items")).toBe(items);
        store.applyConfirmed([{ table: "items", key: "b", value: 4 }]);
        expect(store.list("items")).not.toBe(items);
    });

    it("stops calling a listener that unsubscribed", () => {
        const store = new SyncStore(new Map());
        const listener = vi.fn();
        const unsubscribe = store.subscribe(listener);
        store.applyConfirmed([{ table: "items", key: "a", value: 1 }]);
        unsubscribe();
        store.applyConfirmed([{ table: "items", key: "b", value: 1 }]);
        expect(listener).toHaveBeenCalledTimes(1);
    });
});

describe("index declarations", () => {
    it("names indexes by table and keeps their row type", () => {
        const table = defineSyncTable<{ type: string; tags: string[] }>({
            name: "items",
            // Validation is not under test here.
            schema: undefined as never,
            indexes: {
                byType: (row) => row.type,
                byTag: (row) => row.tags,
            },
        });
        expect(syncIndexName("items", "byType")).toBe("items.byType");
        expect(Object.keys(table.indexes ?? {})).toEqual(["byType", "byTag"]);
        expect(table.indexes?.byTag({ type: "a", tags: ["x", "y"] })).toEqual([
            "x",
            "y",
        ]);
    });
});

describe("index maintenance", () => {
    interface Item {
        type: string;
        tags?: string[];
    }
    const items = defineSyncTable<Item>({
        name: "items",
        schema: undefined as never,
        indexes: {
            byType: (row) => row.type,
            byTag: (row) => row.tags,
        },
    });
    const BY_TYPE = syncIndexName("items", "byType");
    const BY_TAG = syncIndexName("items", "byTag");
    const retype = defineSyncMutation<{ key: string; type: string }>({
        name: "retype",
        apply: (tx, args) => {
            const row = tx.get<Item>("items", args.key);
            if (row) tx.put("items", args.key, { ...row, type: args.type });
        },
    });

    function indexedStore() {
        const store = new SyncStore(
            new Map([retype, remove].map((m) => [m.name, m])),
            [items]
        );
        const batches: SyncChangeSet[] = [];
        store.subscribe((changes) => batches.push(changes));
        return { store, batches };
    }

    const touchedIndexes = (changes: SyncChangeSet) =>
        Object.fromEntries(
            [...changes.indexes].map(([index, values]) => [
                index,
                [...values].sort(),
            ])
        );

    it("files confirmed rows and moves them when they change or go", () => {
        const { store, batches } = indexedStore();
        store.applyConfirmed([
            { table: "items", key: "a", value: { type: "song" } },
            { table: "items", key: "b", value: { type: "song" } },
            { table: "items", key: "c", value: { type: "album" } },
        ]);
        expect(store.index(BY_TYPE, "song")).toEqual(["a", "b"]);
        expect(store.index(BY_TYPE, "album")).toEqual(["c"]);

        store.applyConfirmed([
            { table: "items", key: "a", value: { type: "album" } },
        ]);
        expect(store.index(BY_TYPE, "song")).toEqual(["b"]);
        expect(store.index(BY_TYPE, "album")).toEqual(["c", "a"]);
        expect(touchedIndexes(batches[1])).toEqual({
            [BY_TYPE]: ["album", "song"],
        });

        store.applyConfirmed([{ table: "items", key: "b", value: null }]);
        expect(store.index(BY_TYPE, "song")).toEqual([]);
    });

    it("reports no index change when a row changes but stays filed", () => {
        const { store, batches } = indexedStore();
        store.applyConfirmed([
            { table: "items", key: "a", value: { type: "song" } },
        ]);
        store.applyConfirmed([
            { table: "items", key: "a", value: { type: "song", tags: [] } },
        ]);
        expect(batches[1].indexes.size).toBe(0);
    });

    it("files a row under each of several values", () => {
        const { store } = indexedStore();
        store.applyConfirmed([
            {
                table: "items",
                key: "a",
                value: { type: "song", tags: ["x", "y"] },
            },
        ]);
        expect(store.index(BY_TAG, "x")).toEqual(["a"]);
        expect(store.index(BY_TAG, "y")).toEqual(["a"]);
        store.applyConfirmed([
            { table: "items", key: "a", value: { type: "song", tags: ["y"] } },
        ]);
        expect(store.index(BY_TAG, "x")).toEqual([]);
        expect(store.index(BY_TAG, "y")).toEqual(["a"]);
    });

    it("follows pending mutations and undoes them when they leave", () => {
        const { store } = indexedStore();
        store.applyConfirmed([
            { table: "items", key: "a", value: { type: "song" } },
        ]);
        store.replay([pending("m1", "retype", { key: "a", type: "video" })]);
        expect(store.index(BY_TYPE, "song")).toEqual([]);
        expect(store.index(BY_TYPE, "video")).toEqual(["a"]);

        store.replay([
            pending("m1", "retype", { key: "a", type: "video" }),
            pending("m2", "remove", { key: "a" }),
        ]);
        expect(store.index(BY_TYPE, "video")).toEqual([]);

        store.replay([]);
        expect(store.index(BY_TYPE, "song")).toEqual(["a"]);
        expect(store.index(BY_TYPE, "video")).toEqual([]);
    });

    it("rebuilds from confirmed rows and the overlay after a full replacement", () => {
        const { store } = indexedStore();
        store.applyConfirmed([
            { table: "items", key: "old", value: { type: "song" } },
        ]);
        store.replaceConfirmed([
            ["items", "a", { type: "song" }],
            ["items", "b", { type: "song" }],
        ]);
        store.replay([pending("m1", "retype", { key: "b", type: "album" })]);
        expect(store.index(BY_TYPE, "song")).toEqual(["a"]);
        expect(store.index(BY_TYPE, "album")).toEqual(["b"]);
    });

    it("lets a query re-run only when its index value changes", () => {
        const { store } = indexedStore();
        store.applyConfirmed([
            { table: "items", key: "a", value: { type: "song" } },
        ]);
        const { reads } = store.track((reader) =>
            reader.index(BY_TYPE, "song")
        );
        const albums = store.applyConfirmed([
            { table: "items", key: "z", value: { type: "album" } },
        ]);
        expect(reads.touchedBy(albums)).toBe(false);
        const songs = store.applyConfirmed([
            { table: "items", key: "b", value: { type: "song" } },
        ]);
        expect(reads.touchedBy(songs)).toBe(true);
    });

    it("refuses an index no table declares", () => {
        const { store } = indexedStore();
        expect(() => store.index("items.nope", "x")).toThrow("items.nope");
    });
});

describe("replay identity", () => {
    it("keeps a replayed row's identity when a later replay builds an equal one", () => {
        const { store, batches } = createStore();
        store.applyConfirmed([
            { table: "items", key: "a", value: { name: "A" } },
        ]);
        const queue = [pending("m1", "rename", { key: "a", name: "A2" })];
        store.replay(queue);
        const renamed = store.get("items", "a");
        store.applyConfirmed([
            { table: "items", key: "b", value: { name: "B" } },
        ]);
        store.replay(queue);
        expect(store.get("items", "a")).toBe(renamed);
        expect(batches).toHaveLength(3);
    });
});
