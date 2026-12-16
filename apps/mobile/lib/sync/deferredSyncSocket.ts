import type { SyncSocket } from "@rockit/shared/models/interfaces/syncEngine";

const CONNECTING = 0;
const CLOSED = 3;
/** The close code of a connection that never opened. */
const ABNORMAL_CLOSURE = 1006;

/**
 * A ``SyncSocket`` whose WebSocket is created asynchronously, for platforms
 * that must read the session before connecting. It reports ``CONNECTING``
 * until the socket exists, and a failure to create one as a closed
 * connection, so the engine retries as it does after a dropped socket.
 */
export class DeferredSyncSocket implements SyncSocket {
    onopen: SyncSocket["onopen"] = null;
    onmessage: SyncSocket["onmessage"] = null;
    onclose: SyncSocket["onclose"] = null;
    onerror: SyncSocket["onerror"] = null;
    private socket: WebSocket | null = null;
    private closed = false;

    constructor(open: () => Promise<WebSocket>) {
        open().then(
            (socket) => {
                if (this.closed) {
                    socket.close(1000, "closed before open");
                    return;
                }
                this.socket = socket;
                socket.onopen = (event) => this.onopen?.(event);
                socket.onmessage = (event) => this.onmessage?.(event);
                socket.onclose = (event) => this.onclose?.(event);
                socket.onerror = (event) => this.onerror?.(event);
            },
            (error: unknown) => {
                if (this.closed) return;
                this.closed = true;
                this.onerror?.(error);
                this.onclose?.({
                    code: ABNORMAL_CLOSURE,
                    reason: error instanceof Error ? error.message : "",
                });
            }
        );
    }

    get readyState(): number {
        if (this.socket) return this.socket.readyState;
        return this.closed ? CLOSED : CONNECTING;
    }

    send(data: string): void {
        this.socket?.send(data);
    }

    close(code = 1000, reason = ""): void {
        if (this.socket) {
            this.socket.close(code, reason);
            return;
        }
        if (this.closed) return;
        this.closed = true;
        // A WebSocket reports its close asynchronously; so does this one.
        queueMicrotask(() => this.onclose?.({ code, reason }));
    }
}
