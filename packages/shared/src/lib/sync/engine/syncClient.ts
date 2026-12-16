import {
    SyncBootstrapBeginMessageSchema,
    SyncBootstrapEndMessageSchema,
    SyncBootstrapRowsMessageSchema,
    SyncChangesMessageSchema,
    SyncErrorMessageSchema,
    SyncMutationResultMessageSchema,
    SyncWelcomeMessageSchema,
    type SyncRowOp,
} from "@/dto";
import { atom, onMount, type ReadableAtom } from "nanostores";
import { structuralShare } from "@/lib/sync/engine/structuralShare";
import { SyncReadSet, SyncStore } from "@/lib/sync/engine/syncStore";
import type {
    SyncDiagnostics,
    SyncMeta,
    SyncMutation,
    SyncPendingMutation,
    SyncReader,
    SyncRejection,
    SyncRowRef,
    SyncSocket,
    SyncStatus,
    SyncStorage,
    SyncStorageSnapshot,
    SyncStorageWrite,
    SyncTable,
} from "@/lib/sync/engine/syncTypes";

export const SYNC_PROTOCOL_VERSION = 1;

const RECONNECT_MIN_MS = 500;
const RECONNECT_MAX_MS = 30_000;
const FETCH_BATCH = 200;
/** WebSocket close code the server uses for a missing or invalid session. */
const UNAUTHORIZED_CLOSE_CODE = 4001;
const REFUSED_CLOSE_CODE = 4400;
const PROTOCOL_UNSUPPORTED = "SYNC_PROTOCOL_UNSUPPORTED";
const SOCKET_OPEN = 1;
const OUTBOX_INTERVAL_MS = 30_000;

export interface SyncClientOptions {
    /** ``ws(s)://host/sync/v1`` */
    url: string;
    /** Must match the server's schema version; on mismatch the client re-bootstraps. */
    schemaVersion: number;
    storage: SyncStorage;
    tables: readonly SyncTable[];
    mutations: readonly SyncMutation[];
    createSocket?: (url: string) => SyncSocket;
    createId?: () => string;
    /** How often outbox events are sent while connected; defaults to 30 s. */
    outboxIntervalMs?: number;
    /** Milliseconds clock for round-trip times; defaults to ``Date.now``. */
    now?: () => number;
}

type IncomingOp = { table: string; key: string; value: unknown };

/**
 * Keeps a complete copy of one user's data on the device and in step with the server.
 *
 * Reads are synchronous and served from memory. Mutations apply at once and are
 * sent to the server; an accepted mutation is replaced by the server's data when
 * it arrives through the log, a rejected one is dropped, which undoes it.
 */
export class SyncClient {
    readonly store: SyncStore;
    private readonly statusAtom = atom<SyncStatus>({
        phase: "loading",
        hasData: false,
        progress: 0,
        cursor: null,
        pendingMutations: 0,
        error: null,
        storagePersisted: null,
        storageEvicted: false,
    });
    private readonly rejectionAtom = atom<SyncRejection | null>(null);
    private readonly tables: Map<string, SyncTable>;
    private readonly mutations: Map<string, SyncMutation>;
    private readonly createSocket: (url: string) => SyncSocket;
    private readonly createId: () => string;

    private socket: SyncSocket | null = null;
    private stopped = true;
    private reconnectDelay = RECONNECT_MIN_MS;
    private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    private meta: SyncMeta;
    private pending: SyncPendingMutation[] = [];
    private staged: Map<string, Map<string, unknown>> | null = null;
    private stagedTotal = 0;
    private stagedSchemaVersion: number | null = null;
    private readonly fetching = new Set<string>();
    private writeChain: Promise<void> = Promise.resolve();
    private outboxTimer: ReturnType<typeof setInterval> | null = null;
    /** Pending ids sent on the current connection, so a flush sends each once. */
    private readonly sent = new Set<string>();
    /** When each unanswered mutation was sent, for the round-trip time. */
    private readonly sentAt = new Map<string, number>();
    private roundTripMs: number | null = null;
    private readonly resetHandlers = new Set<() => void | Promise<void>>();
    private readonly serverChangeListeners = new Set<
        (tables: ReadonlySet<string> | null) => void
    >();

    constructor(private readonly options: SyncClientOptions) {
        this.tables = new Map(
            options.tables.map((table) => [table.name, table])
        );
        this.mutations = new Map(
            options.mutations.map((mutation) => [mutation.name, mutation])
        );
        this.store = new SyncStore(this.mutations, options.tables);
        this.createSocket =
            options.createSocket ??
            ((url) => new WebSocket(url) as unknown as SyncSocket);
        this.createId = options.createId ?? defaultId;
        this.meta = {
            cursor: null,
            schemaVersion: options.schemaVersion,
            subscriptions: [],
        };
    }

    get status(): ReadableAtom<SyncStatus> {
        return this.statusAtom;
    }

    /** The latest mutation the server refused; its effect is already undone. */
    get rejections(): ReadableAtom<SyncRejection | null> {
        return this.rejectionAtom;
    }

    /** What a development panel shows: connection state and how much is held. */
    diagnostics(): SyncDiagnostics {
        const status = this.statusAtom.get();
        const rows: Record<string, number> = {};
        for (const table of this.tables.keys())
            rows[table] = this.store.list(table).length;
        return {
            phase: status.phase,
            cursor: status.cursor,
            pendingMutations: status.pendingMutations,
            roundTripMs: this.roundTripMs,
            rows,
        };
    }

    /**
     * A store holding ``read``'s result. It records the rows and tables ``read``
     * touches and re-runs only when a batch changes one of them.
     */
    query<T>(read: (reader: SyncReader) => T): ReadableAtom<T> {
        let reads: SyncReadSet;
        let last: T | undefined;
        const run = (): T => {
            const tracked = this.store.track(read);
            reads = tracked.reads;
            // Unchanged results and rows keep their identity across runs.
            last = structuralShare(last, tracked.value);
            return last;
        };
        const result = atom<T>(run());
        onMount(result, () => {
            result.set(run());
            return this.store.subscribe((changes) => {
                if (reads.touchedBy(changes)) result.set(run());
            });
        });
        return result;
    }

    /** Load the local copy, then connect. Rendering can start once this resolves. */
    async start(): Promise<void> {
        if (this.statusAtom.get().phase === "signed-out") return;
        this.stopped = false;
        this.requestPersistence();
        // A restart reads what this instance wrote, such as mutations made while
        // it was stopped, so queued writes land first.
        await this.writeChain;
        const snapshot = await this.loadStorage();
        // Stopped or reset while loading: the snapshot may belong to a wiped account.
        if (this.stopped) return;
        const usable =
            snapshot.meta !== null &&
            snapshot.meta.schemaVersion === this.options.schemaVersion;
        if (usable && snapshot.meta) {
            this.meta = snapshot.meta;
            this.store.replaceConfirmed(snapshot.rows);
        }
        this.pending = snapshot.pending;
        this.store.replay(this.pending);
        this.setStatus({
            phase: "connecting",
            hasData: usable && snapshot.meta?.cursor !== null,
            cursor: this.meta.cursor,
            storageEvicted: snapshot.evicted === true,
        });
        if (this.stopped) return;
        this.outboxTimer ??= setInterval(
            () => this.flushOutbox(),
            this.options.outboxIntervalMs ?? OUTBOX_INTERVAL_MS
        );
        this.connect();
    }

    /**
     * Read the local copy. Storage the platform evicted, or that can no longer
     * be read, starts empty so the client re-bootstraps instead of failing.
     */
    private async loadStorage(): Promise<SyncStorageSnapshot> {
        try {
            return await this.options.storage.load();
        } catch {
            await this.options.storage.clear().catch(() => undefined);
            return { meta: null, rows: [], pending: [], evicted: true };
        }
    }

    stop(): void {
        this.stopped = true;
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
        if (this.outboxTimer) clearInterval(this.outboxTimer);
        this.outboxTimer = null;
        this.socket?.close(1000, "stopped");
        this.socket = null;
    }

    /** Reconnect now, e.g. when the device comes back online. */
    reconnectNow(): void {
        if (this.stopped || this.socket) return;
        if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
        this.reconnectDelay = RECONNECT_MIN_MS;
        this.connect();
    }

    /** Resolve once every change received so far is in durable storage. */
    flush(): Promise<void> {
        return this.writeChain;
    }

    /**
     * Run ``handler`` when the account's data is wiped, so caches kept beside
     * the client (remote queries, the outbox) are wiped with it. Returns a cleanup.
     */
    onReset(handler: () => void | Promise<void>): () => void {
        this.resetHandlers.add(handler);
        return () => this.resetHandlers.delete(handler);
    }

    /**
     * Run ``listener`` whenever the server's data changes: with the tables a
     * batch of changes touched, or null after a bootstrap replaced everything.
     * Optimistic changes do not count. Returns a cleanup.
     */
    onServerChanges(
        listener: (tables: ReadonlySet<string> | null) => void
    ): () => void {
        this.serverChangeListeners.add(listener);
        return () => this.serverChangeListeners.delete(listener);
    }

    /**
     * Wipe this account from the device, on sign-out: stop syncing, empty the
     * rows in memory, wait for queued writes, clear the storage namespace and
     * run every ``onReset`` handler. The client cannot be started again.
     */
    async reset(): Promise<void> {
        this.stop();
        this.pending = [];
        this.staged = null;
        this.meta = {
            cursor: null,
            schemaVersion: this.options.schemaVersion,
            subscriptions: [],
        };
        this.store.replaceConfirmed([]);
        this.store.replay([]);
        this.rejectionAtom.set(null);
        this.setStatus({
            phase: "signed-out",
            hasData: false,
            progress: 0,
            cursor: null,
            pendingMutations: 0,
            error: null,
        });
        await this.writeChain;
        const handlers = [...this.resetHandlers];
        this.resetHandlers.clear();
        await Promise.all([
            this.options.storage.clear(),
            ...handlers.map(async (handler) => handler()),
        ]);
    }

    /**
     * Send the outbox: every event not yet sent on this connection. It also
     * runs on connect and at an interval; call it when the app goes to the
     * background. Events stay persisted until the server answers.
     */
    flushOutbox(): void {
        this.resendPending();
    }

    /**
     * Apply a mutation now and send it to the server; an outbox event
     * (``defineSyncEvent``) waits for the next flush. Returns its id.
     */
    mutate<A>(name: string, args: A): string {
        if (!this.mutations.has(name))
            throw new Error(`Unknown sync mutation ${name}`);
        const mutation: SyncPendingMutation = {
            id: this.createId(),
            name,
            args,
            ackCursor: null,
        };
        this.pending = [...this.pending, mutation];
        this.store.replay(this.pending);
        this.persist({ puts: [], deletes: [], pending: this.pending });
        this.setStatus({ pendingMutations: this.pending.length });
        if (!this.mutations.get(name)?.deferred) this.sendMutation(mutation);
        return mutation.id;
    }

    /** Keep media outside the library (e.g. an album being viewed) in sync. */
    subscribe(publicIds: string[]): void {
        const added = publicIds.filter(
            (id) => !this.meta.subscriptions.includes(id)
        );
        if (!added.length) return;
        this.meta = {
            ...this.meta,
            subscriptions: [...this.meta.subscriptions, ...added],
        };
        this.persist({ puts: [], deletes: [], meta: this.meta });
        this.send({ type: "subscribe", publicIds: added });
    }

    unsubscribe(publicIds: string[]): void {
        this.meta = {
            ...this.meta,
            subscriptions: this.meta.subscriptions.filter(
                (id) => !publicIds.includes(id)
            ),
        };
        this.persist({ puts: [], deletes: [], meta: this.meta });
        this.send({ type: "unsubscribe", publicIds });
    }

    private connect(): void {
        if (this.stopped) return;
        const socket = this.createSocket(this.options.url);
        this.socket = socket;
        socket.onopen = () => {
            this.reconnectDelay = RECONNECT_MIN_MS;
            socket.send(
                JSON.stringify({
                    type: "hello",
                    protocol: SYNC_PROTOCOL_VERSION,
                    schemaVersion:
                        this.meta.serverSchemaVersion ??
                        this.options.schemaVersion,
                    cursor: this.meta.cursor,
                    subscriptions: this.meta.subscriptions,
                })
            );
        };
        socket.onmessage = (event) => {
            if (socket !== this.socket || typeof event.data !== "string")
                return;
            this.handleMessage(event.data);
        };
        socket.onclose = (event) => {
            if (socket !== this.socket) return;
            this.socket = null;
            this.staged = null;
            this.fetching.clear();
            this.sent.clear();
            this.sentAt.clear();
            if (this.stopped) return;
            if (event.code === UNAUTHORIZED_CLOSE_CODE) {
                this.setStatus({ phase: "unauthorized", error: event.reason });
                return;
            }
            // Retrying cannot help an outdated client; it reconnects only when asked.
            if (
                event.code === REFUSED_CLOSE_CODE &&
                event.reason === PROTOCOL_UNSUPPORTED
            ) {
                this.setStatus({ phase: "unsupported", error: event.reason });
                return;
            }
            this.setStatus({ phase: "offline" });
            this.reconnectTimer = setTimeout(() => {
                this.reconnectTimer = null;
                this.connect();
            }, this.reconnectDelay);
            this.reconnectDelay = Math.min(
                this.reconnectDelay * 2,
                RECONNECT_MAX_MS
            );
        };
        socket.onerror = () => undefined;
    }

    private handleMessage(raw: string): void {
        let data: { type?: unknown };
        try {
            data = JSON.parse(raw) as { type?: unknown };
        } catch {
            return;
        }
        switch (data.type) {
            case "welcome": {
                const welcome = SyncWelcomeMessageSchema.parse(data);
                this.stagedSchemaVersion = welcome.schemaVersion;
                this.setStatus({
                    phase:
                        welcome.mode === "bootstrap"
                            ? "bootstrapping"
                            : "catching-up",
                    progress: 0,
                });
                if (welcome.mode === "catchup") {
                    this.setStatus({ phase: "live" });
                    this.resendPending();
                    // Subscriptions made while offline are in hello, but the server
                    // only follows them from now on: fetch rows not on the device.
                    this.fetchKeys(
                        this.meta.subscriptions.filter(
                            (key) => !this.holds(key)
                        )
                    );
                }
                break;
            }
            case "bootstrap_begin": {
                const begin = SyncBootstrapBeginMessageSchema.parse(data);
                this.staged = new Map();
                this.stagedTotal = Object.values(begin.totals).reduce(
                    (sum, count) => sum + count,
                    0
                );
                break;
            }
            case "bootstrap_rows": {
                const rows = SyncBootstrapRowsMessageSchema.parse(data);
                const staged = this.staged;
                if (!staged) break;
                for (const op of this.validated(rows.ops)) {
                    if (op.value === null) continue;
                    let table = staged.get(op.table);
                    if (!table) staged.set(op.table, (table = new Map()));
                    table.set(op.key, op.value);
                }
                this.setStatus({
                    progress: this.stagedTotal
                        ? Math.min(1, rows.sent / this.stagedTotal)
                        : 1,
                });
                break;
            }
            case "bootstrap_end": {
                const end = SyncBootstrapEndMessageSchema.parse(data);
                const staged = this.staged;
                this.staged = null;
                if (!staged) break;
                const rows: Array<[string, string, unknown]> = [];
                for (const [table, values] of staged) {
                    for (const [key, value] of values)
                        rows.push([table, key, value]);
                }
                this.store.replaceConfirmed(rows);
                this.meta = {
                    ...this.meta,
                    cursor: end.cursor,
                    serverSchemaVersion:
                        this.stagedSchemaVersion ?? this.options.schemaVersion,
                };
                this.settlePending();
                this.persist({
                    replaceAll: true,
                    puts: rows,
                    deletes: [],
                    meta: this.meta,
                    pending: this.pending,
                });
                this.setStatus({
                    phase: "live",
                    hasData: true,
                    progress: 1,
                    cursor: end.cursor,
                });
                this.resendPending();
                this.fetchMissing(rows.map(([table, key]) => ({ table, key })));
                this.emitServerChanges(null);
                break;
            }
            case "changes": {
                const changes = SyncChangesMessageSchema.parse(data);
                const ops = this.validated(changes.ops);
                this.store.applyConfirmed(ops);
                for (const op of ops) this.fetching.delete(op.key);
                const cursor = Math.max(this.meta.cursor ?? 0, changes.cursor);
                this.meta = { ...this.meta, cursor };
                this.settlePending();
                this.persist({
                    puts: ops
                        .filter((op) => op.value !== null)
                        .map((op) => [op.table, op.key, op.value]),
                    deletes: ops
                        .filter((op) => op.value === null)
                        .map((op) => [op.table, op.key]),
                    meta: this.meta,
                    pending: this.pending,
                });
                this.setStatus({ cursor });
                if (ops.length)
                    this.emitServerChanges(new Set(ops.map((op) => op.table)));
                this.fetchMissing(
                    ops
                        .filter((op) => op.value !== null)
                        .map((op) => ({ table: op.table, key: op.key }))
                );
                break;
            }
            case "mutation_result": {
                const result = SyncMutationResultMessageSchema.parse(data);
                const sentAt = this.sentAt.get(result.mutationId);
                if (sentAt !== undefined) {
                    this.sentAt.delete(result.mutationId);
                    this.roundTripMs = this.clock() - sentAt;
                }
                const mutation = this.pending.find(
                    (item) => item.id === result.mutationId
                );
                if (!mutation) break;
                if (result.ok) {
                    mutation.ackCursor = result.cursor ?? this.meta.cursor ?? 0;
                } else {
                    this.pending = this.pending.filter(
                        (item) => item !== mutation
                    );
                    // A refused event is dropped quietly: nobody pressed anything.
                    if (!this.mutations.get(mutation.name)?.deferred)
                        this.rejectionAtom.set({
                            mutationId: mutation.id,
                            name: mutation.name,
                            error: result.error ?? "SYNC_MUTATION_REJECTED",
                        });
                }
                this.settlePending();
                this.persist({ puts: [], deletes: [], pending: this.pending });
                break;
            }
            case "error": {
                const error = SyncErrorMessageSchema.parse(data);
                this.setStatus({ phase: "error", error: error.code });
                break;
            }
            default:
                break;
        }
    }

    /** Drop pending mutations the server answered and whose effect has arrived. */
    private settlePending(): void {
        const cursor = this.meta.cursor ?? -1;
        this.pending = this.pending.filter(
            (item) => item.ackCursor === null || item.ackCursor > cursor
        );
        this.store.replay(this.pending);
        this.setStatus({ pendingMutations: this.pending.length });
    }

    private validated(ops: SyncRowOp[]): IncomingOp[] {
        const valid: IncomingOp[] = [];
        for (const op of ops) {
            const table = this.tables.get(op.table);
            if (!table) continue;
            if (op.value === null) {
                valid.push({ table: op.table, key: op.key, value: null });
                continue;
            }
            const parsed = table.schema.safeParse(op.value);
            if (parsed.success)
                valid.push({
                    table: op.table,
                    key: op.key,
                    value: parsed.data,
                });
            else this.setStatus({ error: `SYNC_INVALID_ROW:${op.table}` });
        }
        return valid;
    }

    /** Ask for rows that the given rows reference but the device does not hold. */
    private fetchMissing(refs: SyncRowRef[]): void {
        const missing = new Set<string>();
        for (const ref of refs) {
            const table = this.tables.get(ref.table);
            const row = this.store.get(ref.table, ref.key);
            if (!table?.references || row === undefined) continue;
            for (const target of table.references(row)) {
                if (
                    !this.store.has(target.table, target.key) &&
                    !this.fetching.has(target.key)
                )
                    missing.add(target.key);
            }
        }
        this.fetchKeys([...missing]);
    }

    private fetchKeys(keys: string[]): void {
        const wanted = keys.filter((key) => !this.fetching.has(key));
        for (let start = 0; start < wanted.length; start += FETCH_BATCH) {
            const batch = wanted.slice(start, start + FETCH_BATCH);
            if (this.socket?.readyState !== SOCKET_OPEN) return;
            batch.forEach((key) => this.fetching.add(key));
            this.send({ type: "fetch", publicIds: batch });
        }
    }

    /** Whether any table holds a row under this key. */
    private holds(key: string): boolean {
        for (const table of this.tables.keys()) {
            if (this.store.has(table, key)) return true;
        }
        return false;
    }

    /** Send what the server has not answered and this connection has not sent. */
    private resendPending(): void {
        for (const mutation of this.pending) {
            if (mutation.ackCursor === null && !this.sent.has(mutation.id))
                this.sendMutation(mutation);
        }
    }

    private sendMutation(mutation: SyncPendingMutation): void {
        if (this.statusAtom.get().phase !== "live") return;
        if (this.socket?.readyState !== SOCKET_OPEN) return;
        this.sent.add(mutation.id);
        this.sentAt.set(mutation.id, this.clock());
        this.send({
            type: "mutate",
            mutationId: mutation.id,
            name: mutation.name,
            args: mutation.args,
        });
    }

    private clock(): number {
        return (this.options.now ?? Date.now)();
    }

    private send(message: Record<string, unknown>): void {
        if (this.socket?.readyState === SOCKET_OPEN)
            this.socket.send(JSON.stringify(message));
    }

    /** Ask once per start; the answer is only recorded, never awaited. */
    private requestPersistence(): void {
        const persist = this.options.storage.persist;
        if (!persist) {
            this.setStatus({ storagePersisted: true });
            return;
        }
        void persist
            .call(this.options.storage)
            .then((storagePersisted) => this.setStatus({ storagePersisted }))
            .catch(() => this.setStatus({ storagePersisted: false }));
    }

    /** Writes run one after another so the stored copy follows memory in order. */
    private persist(change: SyncStorageWrite): void {
        this.writeChain = this.writeChain
            .then(() => this.options.storage.write(change))
            .catch(() =>
                this.setStatus({ error: "SYNC_STORAGE_WRITE_FAILED" })
            );
    }

    private emitServerChanges(tables: ReadonlySet<string> | null): void {
        for (const listener of [...this.serverChangeListeners])
            listener(tables);
    }

    private setStatus(patch: Partial<SyncStatus>): void {
        this.statusAtom.set({ ...this.statusAtom.get(), ...patch });
    }
}

function defaultId(): string {
    const random = () => Math.random().toString(36).slice(2, 10);
    return `${Date.now().toString(36)}-${random()}${random()}`;
}
