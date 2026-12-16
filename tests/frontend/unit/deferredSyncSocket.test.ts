import { describe, expect, it, vi } from "vitest";
import { DeferredSyncSocket } from "../../../apps/mobile/lib/sync/deferredSyncSocket";

class FakeWebSocket {
    readyState = 0;
    onopen: ((event: unknown) => void) | null = null;
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onclose: ((event: { code: number; reason: string }) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    sent: string[] = [];
    closedWith: [number, string] | null = null;
    send(data: string): void {
        this.sent.push(data);
    }
    close(code: number, reason: string): void {
        this.closedWith = [code, reason];
    }
}

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("DeferredSyncSocket", () => {
    it("reports connecting, then relays the real socket's events", async () => {
        const opening = deferred<WebSocket>();
        const socket = new DeferredSyncSocket(() => opening.promise);
        const onopen = vi.fn();
        const onmessage = vi.fn();
        socket.onopen = onopen;
        socket.onmessage = onmessage;
        expect(socket.readyState).toBe(0);

        const real = new FakeWebSocket();
        opening.resolve(real as unknown as WebSocket);
        await flush();
        real.readyState = 1;
        real.onopen?.("open");
        real.onmessage?.({ data: "hi" });
        socket.send("out");

        expect(socket.readyState).toBe(1);
        expect(onopen).toHaveBeenCalledWith("open");
        expect(onmessage).toHaveBeenCalledWith({ data: "hi" });
        expect(real.sent).toEqual(["out"]);
    });

    it("reports a failure to connect as an abnormal close", async () => {
        const socket = new DeferredSyncSocket(() =>
            Promise.reject(new Error("Session unavailable"))
        );
        const onclose = vi.fn();
        socket.onclose = onclose;
        await flush();
        expect(socket.readyState).toBe(3);
        expect(onclose).toHaveBeenCalledWith({
            code: 1006,
            reason: "Session unavailable",
        });
    });

    it("closes a socket that arrives after close() and reports the close once", async () => {
        const opening = deferred<WebSocket>();
        const socket = new DeferredSyncSocket(() => opening.promise);
        const onclose = vi.fn();
        socket.onclose = onclose;
        socket.close(1000, "stopped");
        await flush();
        const real = new FakeWebSocket();
        opening.resolve(real as unknown as WebSocket);
        await flush();
        expect(onclose).toHaveBeenCalledTimes(1);
        expect(onclose).toHaveBeenCalledWith({ code: 1000, reason: "stopped" });
        expect(real.closedWith).not.toBeNull();
        expect(socket.readyState).toBe(3);
    });
});
