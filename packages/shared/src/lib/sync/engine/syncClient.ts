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
import type {
    SyncClientOptions,
    SyncDiagnostics,
    SyncLogger,
    SyncMeta,
    SyncMutation,
    SyncPendingMutation,
    SyncReader,
    SyncRejection,
    SyncRowRef,
    SyncSocket,
    SyncStatus,
    SyncStorageSnapshot,
    SyncStorageWrite,
    SyncTable,
} from "@/models/interfaces/syncEngine";
import { structuralShare } from "@/lib/sync/engine/structuralShare";
import { SyncReadSet, SyncStore } from "@/lib/sync/engine/syncStore";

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
    private readonly logger: SyncLogger | null;
    /** Debug timings, kept only while a logger is set. */
    private startedAt = 0;
    private connectedAt = 0;
    private connectAttempts = 0;
    private bootstrapStartedAt = 0;
    private bootstrapBatches = 0;
    private readyLogged = false;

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
        this.logger = options.logger ?? null;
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
     * ``read``'s result over the visible rows, once and without subscribing:
     * for code outside React that acts on the device's copy, such as starting
     * a queue. Use ``query`` to follow changes.
     */
    read<T>(read: (reader: SyncReader) => T): T {
        return read(this.store);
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
        this.startedAt = elapsedNow();
        this.readyLogged = false;
        this.log("start", { url: this.options.url });
        this.requestPersistence();
        // A restart reads what this instance wrote, such as mutations made while
        // it was stopped, so queued writes land first.
        await this.writeChain;
        const loadStartedAt = elapsedNow();
        const snapshot = await this.loadStorage();
        if (this.logger)
            this.log("storage loaded", {
                ms: since(loadStartedAt),
                rows: snapshot.rows.length,
                byTable: countByTable(snapshot.rows),
                pending: snapshot.pending.length,
                cursor: snapshot.meta?.cursor ?? null,
                schemaVersion: snapshot.meta?.schemaVersion ?? null,
                evicted: snapshot.evicted === true,
            });
        // Stopped or reset while loading: the snapshot may belong to a wiped account.
        if (this.stopped) return;
        const usable =
            snapshot.meta !== null &&
            snapshot.meta.schemaVersion === this.options.schemaVersion;
        const applyStartedAt = elapsedNow();
        if (usable && snapshot.meta) {
            this.meta = snapshot.meta;
            this.store.replaceConfirmed(snapshot.rows);
        } else if (snapshot.meta !== null) {
            this.log("storage discarded", {
                reason: "schema version changed",
                stored: snapshot.meta.schemaVersion,
                expected: this.options.schemaVersion,
            });
        }
        this.pending = snapshot.pending;
        this.store.replay(this.pending);
        this.log("local copy ready", {
            ms: since(applyStartedAt),
            sinceStartMs: since(this.startedAt),
            hasData: usable && snapshot.meta?.cursor !== null,
        });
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
        if (!this.stopped) this.log("stop");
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
        this.log("reset", { reason: "account wiped from this device" });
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
        const appliedAt = elapsedNow();
        this.pending = [...this.pending, mutation];
        this.store.replay(this.pending);
        const deferred = this.mutations.get(name)?.deferred === true;
        this.log(
            "mutation applied",
            {
                name,
                id: mutation.id,
                applyMs: since(appliedAt),
                deferred,
                pending: this.pending.length,
            },
            args
        );
        this.persist({ puts: [], deletes: [], pending: this.pending });
        this.setStatus({ pendingMutations: this.pending.length });
        if (!deferred) this.sendMutation(mutation);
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
        this.connectAttempts += 1;
        const openingAt = elapsedNow();
        this.log("socket connecting", { attempt: this.connectAttempts });
        const socket = this.createSocket(this.options.url);
        this.socket = socket;
        socket.onopen = () => {
            this.connectedAt = elapsedNow();
            this.log("socket open", {
                ms: since(openingAt),
                attempt: this.connectAttempts,
            });
            this.connectAttempts = 0;
            this.reconnectDelay = RECONNECT_MIN_MS;
            this.sendOn(socket, {
                type: "hello",
                protocol: SYNC_PROTOCOL_VERSION,
                schemaVersion:
                    this.meta.serverSchemaVersion ?? this.options.schemaVersion,
                cursor: this.meta.cursor,
                subscriptions: this.meta.subscriptions,
            });
        };
        socket.onmessage = (event) => {
            if (socket !== this.socket || typeof event.data !== "string")
                return;
            this.handleMessage(event.data);
        };
        socket.onclose = (event) => {
            if (socket !== this.socket) return;
            this.log("socket closed", {
                code: event.code,
                reason: event.reason || null,
                connectedMs: this.connectedAt ? since(this.connectedAt) : null,
                stopped: this.stopped,
                unanswered: this.sentAt.size,
                bootstrapInterrupted: this.staged !== null,
            });
            this.connectedAt = 0;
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
            this.log("reconnect scheduled", { inMs: this.reconnectDelay });
            this.reconnectTimer = setTimeout(() => {
                this.reconnectTimer = null;
                this.connect();
            }, this.reconnectDelay);
            this.reconnectDelay = Math.min(
                this.reconnectDelay * 2,
                RECONNECT_MAX_MS
            );
        };
        socket.onerror = () => this.log("socket error");
    }

    private handleMessage(raw: string): void {
        const receivedAt = elapsedNow();
        let data: { type?: unknown };
        try {
            data = JSON.parse(raw) as { type?: unknown };
        } catch {
            this.log("← unparsable message", { bytes: raw.length });
            return;
        }
        const parseMs = since(receivedAt);
        let summary: Record<string, unknown> = {};
        try {
            summary = this.handleParsed(data);
        } finally {
            if (this.logger)
                this.log(
                    `← ${String(data.type)}`,
                    {
                        bytes: raw.length,
                        parseMs,
                        handleMs: since(receivedAt) - parseMs,
                        ...summary,
                    },
                    data
                );
        }
    }

    /** Apply one message; returns what the debug log shows about it. */
    private handleParsed(data: { type?: unknown }): Record<string, unknown> {
        switch (data.type) {
            case "welcome": {
                const welcome = SyncWelcomeMessageSchema.parse(data);
                this.stagedSchemaVersion = welcome.schemaVersion;
                if (welcome.mode === "bootstrap") {
                    this.bootstrapStartedAt = elapsedNow();
                    this.bootstrapBatches = 0;
                }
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
                    this.logReady("catchup");
                }
                return {
                    mode: welcome.mode,
                    schemaVersion: welcome.schemaVersion,
                };
            }
            case "bootstrap_begin": {
                const begin = SyncBootstrapBeginMessageSchema.parse(data);
                this.staged = new Map();
                this.stagedTotal = Object.values(begin.totals).reduce(
                    (sum, count) => sum + count,
                    0
                );
                return { total: this.stagedTotal, totals: begin.totals };
            }
            case "bootstrap_rows": {
                const rows = SyncBootstrapRowsMessageSchema.parse(data);
                const staged = this.staged;
                if (!staged) return { ignored: "no bootstrap in progress" };
                this.bootstrapBatches += 1;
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
                return {
                    ops: rows.ops.length,
                    sent: rows.sent,
                    of: this.stagedTotal,
                    progress: Math.round(this.statusAtom.get().progress * 100),
                };
            }
            case "bootstrap_end": {
                const end = SyncBootstrapEndMessageSchema.parse(data);
                const staged = this.staged;
                this.staged = null;
                if (!staged) return { ignored: "no bootstrap in progress" };
                const rows: Array<[string, string, unknown]> = [];
                for (const [table, values] of staged) {
                    for (const [key, value] of values)
                        rows.push([table, key, value]);
                }
                const replaceStartedAt = elapsedNow();
                this.store.replaceConfirmed(rows);
                const replaceMs = since(replaceStartedAt);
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
                const bootstrapMs = this.bootstrapStartedAt
                    ? since(this.bootstrapStartedAt)
                    : null;
                if (this.logger)
                    this.log("bootstrap complete", {
                        ms: bootstrapMs,
                        rows: rows.length,
                        byTable: countByTable(rows),
                        batches: this.bootstrapBatches,
                        rowsPerSecond: bootstrapMs
                            ? Math.round((rows.length / bootstrapMs) * 1000)
                            : null,
                        storeReplaceMs: replaceMs,
                        cursor: end.cursor,
                    });
                this.bootstrapStartedAt = 0;
                this.logReady("bootstrap");
                return { rows: rows.length, cursor: end.cursor, replaceMs };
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
                return {
                    ops: ops.length,
                    deletes: ops.filter((op) => op.value === null).length,
                    byTable: countOpsByTable(ops),
                    cursor,
                    pending: this.pending.length,
                };
            }
            case "mutation_result": {
                const result = SyncMutationResultMessageSchema.parse(data);
                const sentAt = this.sentAt.get(result.mutationId);
                let roundTripMs: number | null = null;
                if (sentAt !== undefined) {
                    this.sentAt.delete(result.mutationId);
                    this.roundTripMs = roundTripMs = this.clock() - sentAt;
                }
                const mutation = this.pending.find(
                    (item) => item.id === result.mutationId
                );
                const answer = {
                    id: result.mutationId,
                    ok: result.ok,
                    error: result.error ?? null,
                    roundTripMs,
                };
                if (!mutation) return { ...answer, unknown: true };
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
                return {
                    ...answer,
                    name: mutation.name,
                    pending: this.pending.length,
                };
            }
            case "error": {
                const error = SyncErrorMessageSchema.parse(data);
                this.setStatus({ phase: "error", error: error.code });
                return { code: error.code };
            }
            default:
                return { ignored: "unknown type" };
        }
    }

    /** Log, once per start, how long it took until the app had live data. */
    private logReady(mode: "bootstrap" | "catchup"): void {
        if (this.readyLogged || !this.logger) return;
        this.readyLogged = true;
        this.log("live", {
            mode,
            sinceStartMs: since(this.startedAt),
            rows: this.diagnostics().rows,
            pending: this.pending.length,
            cursor: this.meta.cursor,
        });
    }

    private log(
        event: string,
        details?: Record<string, unknown>,
        payload?: unknown
    ): void {
        this.logger?.log(event, details, payload);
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
            else {
                this.log("invalid row dropped", {
                    table: op.table,
                    key: op.key,
                    issues: parsed.error.issues.map(
                        (issue) => `${issue.path.join(".")}: ${issue.message}`
                    ),
                });
                this.setStatus({ error: `SYNC_INVALID_ROW:${op.table}` });
            }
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
            this.sendOn(this.socket, message);
    }

    private sendOn(socket: SyncSocket, message: Record<string, unknown>): void {
        const raw = JSON.stringify(message);
        socket.send(raw);
        if (this.logger)
            this.log(
                `→ ${String(message.type)}`,
                { bytes: raw.length, ...outgoingSummary(message) },
                message
            );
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
            .then((storagePersisted) => {
                this.log("storage persistence", { granted: storagePersisted });
                this.setStatus({ storagePersisted });
            })
            .catch(() => this.setStatus({ storagePersisted: false }));
    }

    /** Writes run one after another so the stored copy follows memory in order. */
    private persist(change: SyncStorageWrite): void {
        const queuedAt = elapsedNow();
        this.writeChain = this.writeChain
            .then(async () => {
                const writeStartedAt = elapsedNow();
                await this.options.storage.write(change);
                if (this.logger)
                    this.log("storage write", {
                        ms: since(writeStartedAt),
                        queuedMs: writeStartedAt - queuedAt,
                        puts: change.puts.length,
                        deletes: change.deletes.length,
                        replaceAll: change.replaceAll === true,
                        pending: change.pending?.length ?? null,
                    });
            })
            .catch((error: unknown) => {
                this.log("storage write failed", { error: String(error) });
                this.setStatus({ error: "SYNC_STORAGE_WRITE_FAILED" });
            });
    }

    private emitServerChanges(tables: ReadonlySet<string> | null): void {
        for (const listener of [...this.serverChangeListeners])
            listener(tables);
    }

    private setStatus(patch: Partial<SyncStatus>): void {
        const previous = this.statusAtom.get();
        this.statusAtom.set({ ...previous, ...patch });
        if (!this.logger) return;
        if (patch.phase !== undefined && patch.phase !== previous.phase)
            this.log(`phase ${previous.phase} → ${patch.phase}`, {
                sinceStartMs: this.startedAt ? since(this.startedAt) : null,
                error: patch.error ?? null,
            });
        else if (patch.error && patch.error !== previous.error)
            this.log("error", { error: patch.error });
    }
}

/** A monotonic milliseconds clock for debug durations. */
function elapsedNow(): number {
    return globalThis.performance?.now() ?? Date.now();
}

function since(startedAt: number): number {
    return Math.round((elapsedNow() - startedAt) * 10) / 10;
}

function countByTable(
    rows: ReadonlyArray<readonly [string, ...unknown[]]>
): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const [table] of rows) counts[table] = (counts[table] ?? 0) + 1;
    return counts;
}

function countOpsByTable(ops: IncomingOp[]): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const op of ops) counts[op.table] = (counts[op.table] ?? 0) + 1;
    return counts;
}

/** What the debug log shows about an outgoing message besides its type. */
function outgoingSummary(
    message: Record<string, unknown>
): Record<string, unknown> {
    switch (message.type) {
        case "hello":
            return {
                cursor: message.cursor,
                schemaVersion: message.schemaVersion,
                subscriptions: (message.subscriptions as unknown[]).length,
            };
        case "mutate":
            return { name: message.name, id: message.mutationId };
        case "fetch":
        case "subscribe":
        case "unsubscribe":
            return { publicIds: (message.publicIds as unknown[]).length };
        default:
            return {};
    }
}

function defaultId(): string {
    const random = () => Math.random().toString(36).slice(2, 10);
    return `${Date.now().toString(36)}-${random()}${random()}`;
}
