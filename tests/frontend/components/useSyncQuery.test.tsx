// @vitest-environment jsdom
import { useState, type ReactNode } from "react";
import { SyncClientContext, useSyncQuery } from "@rockit/ui/headless/sync";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemorySyncStorage } from "../../../packages/shared/src/lib/sync/engine/memorySyncStorage";
import { SyncClient } from "../../../packages/shared/src/lib/sync/engine/syncClient";

afterEach(cleanup);

/** A client that is never started: tests drive its store directly. */
function createClient(): SyncClient {
    const client = new SyncClient({
        url: "ws://test/sync/v1",
        schemaVersion: 1,
        storage: new MemorySyncStorage(),
        tables: [],
        mutations: [],
    });
    client.store.applyConfirmed([
        { table: "items", key: "a", value: { name: "A", tags: ["x"] } },
        { table: "items", key: "b", value: { name: "B", tags: [] } },
    ]);
    return client;
}

function withClient(client: SyncClient, children: ReactNode) {
    return (
        <SyncClientContext.Provider value={client}>
            {children}
        </SyncClientContext.Provider>
    );
}

interface Item {
    name: string;
    tags: string[];
}

describe("useSyncQuery", () => {
    it("re-renders for the rows it read and nothing else", () => {
        const client = createClient();
        let renders = 0;
        function Name({ id }: { id: string }) {
            renders += 1;
            const item = useSyncQuery(
                (reader) => reader.get<Item>("items", id),
                [id]
            );
            return <p>{item?.name ?? "missing"}</p>;
        }
        render(withClient(client, <Name id="a" />));
        expect(screen.getByText("A")).toBeTruthy();
        renders = 0;

        act(() => {
            client.store.applyConfirmed([
                { table: "items", key: "b", value: { name: "B2", tags: [] } },
            ]);
        });
        expect(renders).toBe(0);

        act(() => {
            client.store.applyConfirmed([
                { table: "items", key: "a", value: { name: "A", tags: ["x"] } },
            ]);
        });
        expect(renders).toBe(0);

        act(() => {
            client.store.applyConfirmed([
                {
                    table: "items",
                    key: "a",
                    value: { name: "A2", tags: ["x"] },
                },
            ]);
        });
        expect(renders).toBe(1);
        expect(screen.getByText("A2")).toBeTruthy();
    });

    it("follows a change of deps to the new row", () => {
        const client = createClient();
        let select: (id: string) => void = () => {};
        function Picker() {
            const [id, setId] = useState("a");
            select = setId;
            const name = useSyncQuery(
                (reader) => reader.get<Item>("items", id)?.name,
                [id]
            );
            return <p>{name}</p>;
        }
        render(withClient(client, <Picker />));
        act(() => select("b"));
        expect(screen.getByText("B")).toBeTruthy();
        act(() => {
            client.store.applyConfirmed([
                { table: "items", key: "b", value: { name: "B3", tags: [] } },
            ]);
        });
        expect(screen.getByText("B3")).toBeTruthy();
    });

    it("keeps unchanged rows identical so memoized children skip work", () => {
        const client = createClient();
        const seen: (readonly Item[])[] = [];
        function List() {
            const items = useSyncQuery(
                (reader) => reader.list<Item>("items"),
                []
            );
            seen.push(items);
            return <p>{items.length}</p>;
        }
        render(withClient(client, <List />));
        act(() => {
            client.store.applyConfirmed([
                { table: "items", key: "c", value: { name: "C", tags: [] } },
            ]);
        });
        const [before, after] = [seen[0], seen.at(-1)!];
        expect(after).toHaveLength(3);
        const a = (list: readonly Item[]) =>
            list.find((item) => item.name === "A");
        expect(a(after)).toBe(a(before));
    });

    it("throws outside a provider", () => {
        function Orphan() {
            useSyncQuery(() => 1, []);
            return null;
        }
        expect(() => render(<Orphan />)).toThrow(/outside SyncProvider/);
    });
});
