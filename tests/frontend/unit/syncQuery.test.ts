import { describe, expect, it, vi } from "vitest";
import { MemorySyncStorage } from "../../../packages/shared/src/lib/sync/memorySyncStorage";
import { SyncClient } from "../../../packages/shared/src/lib/sync/syncClient";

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
