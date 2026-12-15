// @vitest-environment jsdom
import { useContext } from "react";
import {
    SyncClientContext,
    SyncProvider,
    SyncViewerContext,
    useSyncSignOut,
    type SyncAdapters,
} from "@rockit/ui/headless/sync";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemorySyncStorage } from "../../../packages/shared/src/lib/sync/memorySyncStorage";
import type { SyncSocket } from "../../../packages/shared/src/lib/sync/syncTypes";

afterEach(cleanup);

class IdleSocket implements SyncSocket {
    readyState = 0;
    onopen = null;
    onmessage = null;
    onclose: ((event: { code: number; reason: string }) => void) | null = null;
    onerror = null;
    send(): void {}
    close(code = 1000, reason = ""): void {
        this.readyState = 3;
        this.onclose?.({ code, reason });
    }
}

function createAdapters() {
    const resume = new Set<() => void>();
    const sockets: IdleSocket[] = [];
    const storages = new Map<string, MemorySyncStorage>();
    const adapters: SyncAdapters = {
        createStorage: vi.fn((publicId: string) => {
            const storage = new MemorySyncStorage();
            storages.set(publicId, storage);
            return storage;
        }),
        createSocket: () => {
            const socket = new IdleSocket();
            sockets.push(socket);
            return socket;
        },
        subscribeToResume: (listener) => {
            resume.add(listener);
            return () => resume.delete(listener);
        },
    };
    return { adapters, resume, sockets, storages };
}

function Probe() {
    const client = useContext(SyncClientContext);
    const viewer = useContext(SyncViewerContext);
    return <p>{client ? `client for ${viewer?.publicId}` : "no client"}</p>;
}

const alice = { publicId: "alice", username: "Alice" };
const bob = { publicId: "bob", username: "Bob" };

describe("SyncProvider", () => {
    it("shows the fallback until the viewer's client exists, then the app", async () => {
        const { adapters } = createAdapters();
        render(
            <SyncProvider
                url="ws://test/sync/v1"
                viewer={alice}
                adapters={adapters}
                fallback={<p>loading</p>}
            >
                <Probe />
            </SyncProvider>
        );
        expect(await screen.findByText("client for alice")).toBeTruthy();
        expect(adapters.createStorage).toHaveBeenCalledWith("alice");
    });

    it("renders only the fallback when nobody is signed in", () => {
        const { adapters } = createAdapters();
        render(
            <SyncProvider
                url="ws://test/sync/v1"
                viewer={null}
                adapters={adapters}
                fallback={<p>signed out</p>}
            >
                <Probe />
            </SyncProvider>
        );
        expect(screen.getByText("signed out")).toBeTruthy();
        expect(adapters.createStorage).not.toHaveBeenCalled();
    });

    it("never shows the previous user's client after a switch", async () => {
        const { adapters } = createAdapters();
        const seen: string[] = [];
        function Recorder() {
            const client = useContext(SyncClientContext);
            const viewer = useContext(SyncViewerContext);
            if (client) seen.push(viewer?.publicId ?? "?");
            return null;
        }
        const tree = (viewer: typeof alice) => (
            <SyncProvider
                url="ws://test/sync/v1"
                viewer={viewer}
                adapters={adapters}
            >
                <Recorder />
                <Probe />
            </SyncProvider>
        );
        const { rerender } = render(tree(alice));
        await screen.findByText("client for alice");
        const clients: unknown[] = [];
        function Capture() {
            clients.push(useContext(SyncClientContext));
            return null;
        }
        rerender(
            <SyncProvider
                url="ws://test/sync/v1"
                viewer={bob}
                adapters={adapters}
            >
                <Capture />
                <Probe />
            </SyncProvider>
        );
        await screen.findByText("client for bob");
        expect(new Set(clients.filter(Boolean)).size).toBe(1);
        expect(seen.every((id) => id === "alice")).toBe(true);
        expect(adapters.createStorage).toHaveBeenLastCalledWith("bob");
    });

    it("reconnects on resume and stops the client on unmount", async () => {
        const { adapters, resume, sockets } = createAdapters();
        const { unmount } = render(
            <SyncProvider
                url="ws://test/sync/v1"
                viewer={alice}
                adapters={adapters}
            >
                <Probe />
            </SyncProvider>
        );
        await screen.findByText("client for alice");
        expect(resume.size).toBe(1);
        await act(async () => {
            sockets[0].close(1006, "lost");
        });
        const before = sockets.length;
        act(() => {
            for (const listener of resume) listener();
        });
        expect(sockets.length).toBe(before + 1);
        unmount();
        expect(resume.size).toBe(0);
        expect(sockets.at(-1)?.readyState).toBe(3);
    });

    it("wipes the account and calls onUnauthorized on a 4001 close", async () => {
        const { adapters, sockets, storages } = createAdapters();
        const onUnauthorized = vi.fn();
        render(
            <SyncProvider
                url="ws://test/sync/v1"
                viewer={alice}
                adapters={adapters}
                onUnauthorized={onUnauthorized}
            >
                <Probe />
            </SyncProvider>
        );
        await screen.findByText("client for alice");
        const storage = storages.get("alice")!;
        await storage.write({
            puts: [["library", "pl1", { publicId: "pl1" }]],
            deletes: [],
        });
        await act(async () => {
            sockets[0].close(4001, "unauthorized");
        });
        await vi.waitFor(() => expect(onUnauthorized).toHaveBeenCalledTimes(1));
        expect((await storage.load()).rows).toEqual([]);
        expect(sockets).toHaveLength(1);
    });

    it("signs out through useSyncSignOut", async () => {
        const { adapters, storages } = createAdapters();
        let signOut: (() => Promise<void>) | null = null;
        function SignOut() {
            signOut = useSyncSignOut();
            return null;
        }
        render(
            <SyncProvider
                url="ws://test/sync/v1"
                viewer={alice}
                adapters={adapters}
            >
                <SignOut />
            </SyncProvider>
        );
        await vi.waitFor(() => expect(signOut).not.toBeNull());
        const storage = storages.get("alice")!;
        await storage.write({
            puts: [["library", "pl1", { publicId: "pl1" }]],
            deletes: [],
        });
        await act(async () => {
            await signOut!();
        });
        expect((await storage.load()).rows).toEqual([]);
    });
});
