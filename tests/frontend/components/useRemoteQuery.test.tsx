// @vitest-environment jsdom
import {
    SyncProvider,
    useRemoteQuery,
    type SyncAdapters,
} from "@rockit/ui/headless/sync";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
// The tests resolve zod through the shared package, which owns the dependency.
import { z } from "../../../packages/shared/node_modules/zod";
import { MemorySyncStorage } from "../../../packages/shared/src/lib/sync/engine/memorySyncStorage";
import { defineRemoteQuery } from "../../../packages/shared/src/lib/sync/engine/remoteQuery";
import type { SyncSocket } from "../../../packages/shared/src/models/interfaces/syncEngine";

afterEach(cleanup);

class IdleSocket implements SyncSocket {
    readyState = 0;
    onopen = null;
    onmessage = null;
    onclose = null;
    onerror = null;
    send(): void {}
    close(): void {
        this.readyState = 3;
    }
}

const requests: Array<{
    term: string;
    signal: AbortSignal;
    resolve: (value: string[]) => void;
}> = [];

const search = defineRemoteQuery({
    name: "test.search",
    schema: z.array(z.string()),
    fetch: (term: string, signal) =>
        new Promise<string[]>((resolve) =>
            requests.push({ term, signal, resolve })
        ),
});

function Results({ term }: { term: string }) {
    const { data, fetching } = useRemoteQuery(search, term);
    return (
        <p>
            {fetching ? "fetching" : "idle"}: {(data ?? []).join(",")}
        </p>
    );
}

function renderWith(storage: MemorySyncStorage, term: string) {
    const adapters: SyncAdapters = {
        createStorage: () => storage,
        createSocket: () => new IdleSocket(),
    };
    const ui = (value: string) => (
        <SyncProvider
            url="ws://test/sync/v1"
            viewer={{ publicId: "alice", username: "Alice" }}
            adapters={adapters}
        >
            <Results term={value} />
        </SyncProvider>
    );
    const view = render(ui(term));
    return { rerender: (value: string) => view.rerender(ui(value)) };
}

describe("useRemoteQuery", () => {
    it("fetches, shows the answer and cancels the request for old params", async () => {
        requests.length = 0;
        const { rerender } = renderWith(new MemorySyncStorage(), "ro");
        expect(await screen.findByText("fetching:")).toBeTruthy();
        rerender("roc");
        await act(async () => undefined);
        expect(requests.map((request) => request.term)).toEqual(["ro", "roc"]);
        expect(requests[0].signal.aborted).toBe(true);
        await act(async () => requests[1].resolve(["Rock"]));
        expect(screen.getByText("idle: Rock")).toBeTruthy();
    });

    it("shows the stored value on the first render after a restart", async () => {
        requests.length = 0;
        const storage = new MemorySyncStorage();
        await storage.writeCache({
            puts: [
                {
                    key: 'test.search\u0000"jazz"',
                    value: ["Blue"],
                    updatedAt: 1,
                },
            ],
            deletes: [],
        });
        renderWith(storage, "jazz");
        expect(await screen.findByText("fetching: Blue")).toBeTruthy();
    });
});

describe("SyncProvider outbox", () => {
    it("flushes the outbox when the app goes to the background or resumes", async () => {
        const background = new Set<() => void>();
        const resume = new Set<() => void>();
        const { SyncClient } =
            await import("../../../packages/shared/src/lib/sync/engine/syncClient");
        const flush = vi.spyOn(SyncClient.prototype, "flushOutbox");
        render(
            <SyncProvider
                url="ws://test/sync/v1"
                viewer={{ publicId: "alice", username: "Alice" }}
                adapters={{
                    createStorage: () => new MemorySyncStorage(),
                    createSocket: () => new IdleSocket(),
                    subscribeToBackground: (listener) => {
                        background.add(listener);
                        return () => background.delete(listener);
                    },
                    subscribeToResume: (listener) => {
                        resume.add(listener);
                        return () => resume.delete(listener);
                    },
                }}
            >
                <p>app</p>
            </SyncProvider>
        );
        await screen.findByText("app");
        flush.mockClear();
        act(() => background.forEach((listener) => listener()));
        act(() => resume.forEach((listener) => listener()));
        expect(flush).toHaveBeenCalledTimes(2);
        flush.mockRestore();
    });
});
