// @vitest-environment jsdom
import type { ReactNode } from "react";
import { createAtom } from "@rockit/shared";
import {
    SyncClientContext,
    SyncViewerContext,
    useSyncAtom,
    useSyncClient,
    useSyncStatus,
    useViewer,
} from "@rockit/ui/headless/sync";
import {
    act,
    cleanup,
    render,
    renderHook,
    screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { MemorySyncStorage } from "../../../packages/shared/src/lib/sync/engine/memorySyncStorage";
import { SyncClient } from "../../../packages/shared/src/lib/sync/engine/syncClient";

afterEach(cleanup);

const viewer = { publicId: "alice", username: "Alice" };

function createClient(): SyncClient {
    return new SyncClient({
        url: "ws://test/sync/v1",
        schemaVersion: 1,
        storage: new MemorySyncStorage(),
        tables: [],
        mutations: [],
    });
}

describe("sync client hooks", () => {
    it("return the provided client and viewer", () => {
        const client = createClient();
        const wrapper = ({ children }: { children: ReactNode }) => (
            <SyncClientContext.Provider value={client}>
                <SyncViewerContext.Provider value={viewer}>
                    {children}
                </SyncViewerContext.Provider>
            </SyncClientContext.Provider>
        );
        const { result } = renderHook(
            () => ({ client: useSyncClient(), viewer: useViewer() }),
            { wrapper }
        );
        expect(result.current.client).toBe(client);
        expect(result.current.viewer).toBe(viewer);
    });

    it("throw outside a provider", () => {
        expect(() => renderHook(() => useSyncClient())).toThrow(
            /outside SyncProvider/
        );
        expect(() => renderHook(() => useViewer())).toThrow(
            /outside SyncProvider/
        );
    });

    it("follow the client's status", () => {
        const client = createClient();
        function Phase() {
            return <p>{useSyncStatus().phase}</p>;
        }
        render(
            <SyncClientContext.Provider value={client}>
                <Phase />
            </SyncClientContext.Provider>
        );
        const initial = client.status.get().phase;
        expect(screen.getByText(initial)).toBeTruthy();
    });

    it("re-render when an atom changes", () => {
        const store = createAtom(1);
        const { result } = renderHook(() => useSyncAtom(store));
        act(() => store.set(2));
        expect(result.current).toBe(2);
    });
});
