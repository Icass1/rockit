import { describe, expect, it, vi } from "vitest";
// The tests resolve zod through the shared package, which owns the dependency.
import { z } from "../../../packages/shared/node_modules/zod";
import { MemorySyncStorage } from "../../../packages/shared/src/lib/sync/engine/memorySyncStorage";
import {
    defineRemoteQuery,
    RemoteQueryClient,
    remoteQueryKey,
} from "../../../packages/shared/src/lib/sync/engine/remoteQuery";
import type { RemoteQuerySyncSource } from "../../../packages/shared/src/models/interfaces/remoteQuery";

const StatsSchema = z.object({ plays: z.number() });

/** A fetch whose calls the test resolves or rejects by hand. */
function controlledFetch<T>() {
    const calls: Array<{
        params: unknown;
        signal: AbortSignal;
        resolve: (value: T) => void;
        reject: (error: unknown) => void;
    }> = [];
    const fetch = vi.fn(
        (params: unknown, signal: AbortSignal) =>
            new Promise<T>((resolve, reject) =>
                calls.push({ params, signal, resolve, reject })
            )
    );
    return { fetch, calls };
}

function fakeSync() {
    const changes = new Set<(tables: ReadonlySet<string> | null) => void>();
    const resets = new Set<() => void | Promise<void>>();
    const source: RemoteQuerySyncSource = {
        onServerChanges: (listener) => {
            changes.add(listener);
            return () => changes.delete(listener);
        },
        onReset: (handler) => {
            resets.add(handler);
            return () => resets.delete(handler);
        },
    };
    return {
        source,
        change: (tables: string[] | null) =>
            changes.forEach((listener) =>
                listener(tables ? new Set(tables) : null)
            ),
        reset: () => Promise.all([...resets].map((handler) => handler())),
    };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("RemoteQueryClient", () => {
    it("keys values by query name and params, whatever their order", () => {
        const query = defineRemoteQuery({
            name: "stats.range",
            schema: StatsSchema,
            fetch: async () => ({ plays: 0 }),
        });
        expect(remoteQueryKey(query, { from: 1, to: 2 })).toBe(
            remoteQueryKey(query, { to: 2, from: 1 })
        );
        expect(remoteQueryKey(query, { from: 1, to: 2 })).not.toBe(
            remoteQueryKey(
                { ...query, name: "stats.other" },
                { from: 1, to: 2 }
            )
        );
    });

    it("fetches on first listen and validates the answer", async () => {
        const { fetch, calls } = controlledFetch<unknown>();
        const query = defineRemoteQuery({
            name: "stats",
            schema: StatsSchema,
            fetch,
        });
        const client = new RemoteQueryClient({
            storage: new MemorySyncStorage(),
        });
        const handle = client.query(query, { range: "week" });
        expect(fetch).not.toHaveBeenCalled();
        const stop = handle.listen(() => undefined);
        expect(handle.get().fetching).toBe(true);
        calls[0].resolve({ plays: "many" });
        await tick();
        expect(handle.get()).toMatchObject({
            data: undefined,
            fetching: false,
            error: "REMOTE_QUERY_INVALID",
        });
        handle.refetch();
        calls[1].resolve({ plays: 3 });
        await tick();
        expect(handle.get()).toMatchObject({
            data: { plays: 3 },
            error: null,
        });
        stop();
    });

    it("serves the cached value synchronously, then revalidates", async () => {
        const storage = new MemorySyncStorage();
        await storage.writeCache({
            puts: [
                {
                    key: "stats\u0000null",
                    value: { plays: 1 },
                    updatedAt: 100,
                },
            ],
            deletes: [],
        });
        const { fetch, calls } = controlledFetch<unknown>();
        const query = defineRemoteQuery({
            name: "stats",
            schema: StatsSchema,
            fetch,
        });
        const client = new RemoteQueryClient({ storage, now: () => 200 });
        await client.load();
        const handle = client.query(query, null);
        expect(handle.get().data).toEqual({ plays: 1 });
        handle.listen(() => undefined);
        expect(handle.get()).toMatchObject({
            data: { plays: 1 },
            fetching: true,
        });
        calls[0].resolve({ plays: 2 });
        await tick();
        expect(handle.get()).toMatchObject({
            data: { plays: 2 },
            updatedAt: 200,
        });
    });

    it("keeps a fresh value without fetching", async () => {
        let now = 1000;
        const { fetch, calls } = controlledFetch<unknown>();
        const query = defineRemoteQuery({
            name: "stats",
            schema: StatsSchema,
            fetch,
            freshForMs: 500,
        });
        const client = new RemoteQueryClient({
            storage: new MemorySyncStorage(),
            now: () => now,
        });
        const stop = client.query(query, null).listen(() => undefined);
        calls[0].resolve({ plays: 1 });
        await tick();
        stop();
        await tick();
        now = 1400;
        client.query(query, null).listen(() => undefined);
        expect(fetch).toHaveBeenCalledTimes(1);
        now = 1600;
        const again = client.query(query, { other: true });
        again.listen(() => undefined);
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("persists fetched values through the storage adapter", async () => {
        const storage = new MemorySyncStorage();
        const query = defineRemoteQuery({
            name: "stats",
            schema: StatsSchema,
            fetch: async () => ({ plays: 7 }),
        });
        const first = new RemoteQueryClient({ storage, now: () => 5 });
        first.query(query, null).listen(() => undefined);
        await tick();
        expect(await storage.loadCache()).toEqual([
            { key: "stats\u0000null", value: { plays: 7 }, updatedAt: 5 },
        ]);
        const second = new RemoteQueryClient({ storage });
        await second.load();
        expect(second.query(query, null).get().data).toEqual({ plays: 7 });
    });

    it("drops a stored value its schema no longer accepts", async () => {
        const storage = new MemorySyncStorage();
        await storage.writeCache({
            puts: [{ key: "stats\u0000null", value: { old: 1 }, updatedAt: 1 }],
            deletes: [],
        });
        const query = defineRemoteQuery({
            name: "stats",
            schema: StatsSchema,
            fetch: () => new Promise<{ plays: number }>(() => undefined),
        });
        const client = new RemoteQueryClient({ storage });
        await client.load();
        expect(client.query(query, null).get().data).toBeUndefined();
        await tick();
        expect(await storage.loadCache()).toEqual([]);
    });

    it("evicts the least recently updated entries beyond the limit", async () => {
        const storage = new MemorySyncStorage();
        let now = 0;
        const query = defineRemoteQuery({
            name: "search",
            schema: z.string(),
            fetch: async (term: string) => term.toUpperCase(),
        });
        const client = new RemoteQueryClient({
            storage,
            maxEntries: 2,
            now: () => ++now,
        });
        for (const term of ["a", "b", "c"]) {
            const stop = client.query(query, term).listen(() => undefined);
            await tick();
            stop();
        }
        const keys = (await storage.loadCache()).map((entry) => entry.key);
        expect(keys.sort()).toEqual(['search\u0000"b"', 'search\u0000"c"']);
    });

    it("refetches open queries when a table they name changes on the server", async () => {
        const sync = fakeSync();
        const { fetch, calls } = controlledFetch<unknown>();
        const query = defineRemoteQuery({
            name: "recent-mix",
            schema: StatsSchema,
            fetch,
            invalidatedBy: ["recent"],
        });
        const client = new RemoteQueryClient({
            storage: new MemorySyncStorage(),
            sync: sync.source,
        });
        const handle = client.query(query, null);
        handle.listen(() => undefined);
        calls[0].resolve({ plays: 1 });
        await tick();
        sync.change(["media"]);
        expect(fetch).toHaveBeenCalledTimes(1);
        sync.change(["recent"]);
        expect(fetch).toHaveBeenCalledTimes(2);
        sync.change(null);
        expect(fetch).toHaveBeenCalledTimes(3);
    });

    it("marks closed queries stale so the next opening refetches", async () => {
        const sync = fakeSync();
        const { fetch, calls } = controlledFetch<unknown>();
        const query = defineRemoteQuery({
            name: "recent-mix",
            schema: StatsSchema,
            fetch,
            invalidatedBy: ["recent"],
            freshForMs: 60_000,
        });
        const client = new RemoteQueryClient({
            storage: new MemorySyncStorage(),
            sync: sync.source,
        });
        const stop = client.query(query, null).listen(() => undefined);
        calls[0].resolve({ plays: 1 });
        await tick();
        stop();
        await tick();
        client.query(query, null).listen(() => undefined);
        expect(fetch).toHaveBeenCalledTimes(1);
        sync.change(["recent"]);
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("cancels a request that a newer one or a closed screen made outdated", async () => {
        const { fetch, calls } = controlledFetch<unknown>();
        const query = defineRemoteQuery({
            name: "search",
            schema: z.string(),
            fetch,
        });
        const client = new RemoteQueryClient({
            storage: new MemorySyncStorage(),
        });
        const handle = client.query(query, "ro");
        const stop = handle.listen(() => undefined);
        handle.refetch();
        expect(calls[0].signal.aborted).toBe(true);
        calls[0].resolve("late");
        await tick();
        expect(handle.get().data).toBeUndefined();

        stop();
        await tick();
        expect(calls[1].signal.aborted).toBe(true);
        expect(handle.get().fetching).toBe(false);
    });

    it("keeps the request when a listener leaves and returns in the same tick", async () => {
        const { fetch, calls: requests } = controlledFetch<unknown>();
        const query = defineRemoteQuery({
            name: "search",
            schema: z.string(),
            fetch,
        });
        const client = new RemoteQueryClient({
            storage: new MemorySyncStorage(),
        });
        const handle = client.query(query, "rock");
        handle.listen(() => undefined)();
        handle.listen(() => undefined);
        await tick();
        expect(requests[0].signal.aborted).toBe(false);
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it("reports a failed request and keeps the last value", async () => {
        const { fetch, calls } = controlledFetch<unknown>();
        const query = defineRemoteQuery({
            name: "stats",
            schema: StatsSchema,
            fetch,
        });
        const client = new RemoteQueryClient({
            storage: new MemorySyncStorage(),
        });
        const handle = client.query(query, null);
        handle.listen(() => undefined);
        calls[0].resolve({ plays: 4 });
        await tick();
        handle.refetch();
        calls[1].reject(new Error("STATS_UNAVAILABLE"));
        await tick();
        expect(handle.get()).toMatchObject({
            data: { plays: 4 },
            fetching: false,
            error: "STATS_UNAVAILABLE",
        });
    });

    it("forgets every value when the account is wiped", async () => {
        const sync = fakeSync();
        const { fetch, calls } = controlledFetch<unknown>();
        const query = defineRemoteQuery({
            name: "stats",
            schema: StatsSchema,
            fetch,
        });
        const client = new RemoteQueryClient({
            storage: new MemorySyncStorage(),
            sync: sync.source,
        });
        const handle = client.query(query, null);
        handle.listen(() => undefined);
        calls[0].resolve({ plays: 4 });
        await tick();
        handle.refetch();
        await sync.reset();
        expect(calls[1].signal.aborted).toBe(true);
        expect(handle.get()).toMatchObject({
            data: undefined,
            fetching: false,
        });
        handle.refetch();
        expect(fetch).toHaveBeenCalledTimes(2);
    });
});
