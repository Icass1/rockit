import { describe, expect, it, vi } from "vitest";
import { MemorySyncStorage } from "../../../packages/shared/src/lib/sync/engine/memorySyncStorage";
import { SyncClient } from "../../../packages/shared/src/lib/sync/engine/syncClient";

/** A client that is never started: tests drive its store directly. */
function createClient() {
    const client = new SyncClient({
        url: "ws://test/sync/v1",
        schemaVersion: 1,
        storage: new MemorySyncStorage(),
        tables: [],
        mutations: [],
    });
    return { client, store: client.store };
}

function observe<T>(store: {
    subscribe(listener: (value: T) => void): () => void;
}) {
    const values: T[] = [];
    const unsubscribe = store.subscribe((value) => values.push(value));
    values.length = 0;
    return { values, unsubscribe };
}

describe("SyncClient.query", () => {
    it("re-runs only when a row it read changes", () => {
        const { client, store } = createClient();
        store.applyConfirmed([
            { table: "items", key: "a", value: { name: "A" } },
            { table: "items", key: "b", value: { name: "B" } },
        ]);
        let runs = 0;
        const query = client.query((reader) => {
            runs += 1;
            return reader.get<{ name: string }>("items", "a")?.name;
        });
        const { values } = observe(query);
        runs = 0;

        store.applyConfirmed([
            { table: "items", key: "b", value: { name: "B2" } },
        ]);
        store.applyConfirmed([{ table: "other", key: "a", value: 1 }]);
        expect(runs).toBe(0);

        store.applyConfirmed([
            { table: "items", key: "a", value: { name: "A2" } },
        ]);
        expect(runs).toBe(1);
        expect(values).toEqual(["A2"]);
    });

    it("re-runs when a row it looked for and missed appears", () => {
        const { client, store } = createClient();
        const query = client.query((reader) => reader.has("items", "later"));
        const { values } = observe(query);
        store.applyConfirmed([{ table: "items", key: "later", value: 1 }]);
        expect(values).toEqual([true]);
    });

    it("re-runs on any change to a table it listed", () => {
        const { client, store } = createClient();
        const query = client.query((reader) => reader.list("items").length);
        const { values } = observe(query);
        store.applyConfirmed([{ table: "items", key: "x", value: 1 }]);
        store.applyConfirmed([{ table: "other", key: "x", value: 1 }]);
        expect(values).toEqual([1]);
    });

    it("follows the rows each run reads, not only the first run's", () => {
        const { client, store } = createClient();
        store.applyConfirmed([
            { table: "pointer", key: "p", value: "a" },
            { table: "items", key: "a", value: "A" },
            { table: "items", key: "b", value: "B" },
        ]);
        const query = client.query((reader) => {
            const key = reader.get<string>("pointer", "p");
            return key ? reader.get<string>("items", key) : undefined;
        });
        const { values } = observe(query);
        store.applyConfirmed([{ table: "pointer", key: "p", value: "b" }]);
        store.applyConfirmed([{ table: "items", key: "a", value: "A2" }]);
        store.applyConfirmed([{ table: "items", key: "b", value: "B2" }]);
        expect(values).toEqual(["B", "B2"]);
    });

    it("re-runs after a full replacement", () => {
        const { client, store } = createClient();
        const query = client.query((reader) => reader.get("items", "a"));
        const { values } = observe(query);
        store.replaceConfirmed([["items", "a", "A"]]);
        expect(values).toEqual(["A"]);
    });

    it("stops listening once nobody observes it", () => {
        vi.useFakeTimers();
        const { client, store } = createClient();
        let runs = 0;
        const query = client.query((reader) => {
            runs += 1;
            return reader.get("items", "a");
        });
        const { unsubscribe } = observe(query);
        unsubscribe();
        // Nanostores unmounts a store a moment after its last listener leaves.
        vi.runAllTimers();
        vi.useRealTimers();
        runs = 0;
        store.applyConfirmed([{ table: "items", key: "a", value: 1 }]);
        expect(runs).toBe(0);
    });
});

describe("structural sharing", () => {
    it("keeps a row's identity when the server sends it again unchanged", () => {
        const { store } = createClient();
        store.applyConfirmed([{ table: "items", key: "a", value: { n: [1] } }]);
        const row = store.get("items", "a");
        const changes = store.applyConfirmed([
            { table: "items", key: "a", value: { n: [1] } },
        ]);
        expect(store.get("items", "a")).toBe(row);
        expect(changes.rows.size).toBe(0);
    });

    it("keeps unchanged parts of a row the server changed", () => {
        const { store } = createClient();
        store.applyConfirmed([
            { table: "items", key: "a", value: { tags: ["x"], name: "A" } },
        ]);
        const before = store.get<{ tags: string[] }>("items", "a")!;
        store.applyConfirmed([
            { table: "items", key: "a", value: { tags: ["x"], name: "B" } },
        ]);
        expect(store.get<{ tags: string[] }>("items", "a")!.tags).toBe(
            before.tags
        );
    });

    it("returns the same result object when a re-run computes equal data", () => {
        const { client, store } = createClient();
        store.applyConfirmed([
            { table: "items", key: "a", value: { name: "A", n: 1 } },
            { table: "items", key: "b", value: { name: "B", n: 1 } },
        ]);
        const query = client.query((reader) =>
            reader.list<{ name: string; n: number }>("items").map((row) => ({
                name: row.name,
            }))
        );
        const { values } = observe(query);
        const first = query.get();
        // The table changes, so the query re-runs, but its result is equal.
        store.applyConfirmed([
            { table: "items", key: "a", value: { name: "A", n: 2 } },
        ]);
        expect(values).toEqual([]);
        expect(query.get()).toBe(first);

        store.applyConfirmed([
            { table: "items", key: "b", value: { name: "B2", n: 2 } },
        ]);
        expect(query.get()[0]).toBe(first[0]);
        expect(query.get()[1]).not.toBe(first[1]);
    });
});
