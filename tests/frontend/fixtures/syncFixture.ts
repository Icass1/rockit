import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer, type WebSocket } from "ws";
import * as dto from "../../../packages/shared/src/dto/index";
import { rockitSyncMutations } from "../../../packages/shared/src/lib/sync/domain/mutations/rockitSyncMutations";
import { SYNC_MUTATIONS } from "../../../packages/shared/src/lib/sync/domain/mutations/syncMutationNames";
import { ROCKIT_SYNC_SCHEMA_VERSION } from "../../../packages/shared/src/lib/sync/domain/rockitSyncSchema";
import { syncMediaRef } from "../../../packages/shared/src/lib/sync/domain/tables/syncRowRefs";
import { SYNC_TABLES } from "../../../packages/shared/src/lib/sync/domain/tables/syncTableNames";
import { SYNC_PROTOCOL_VERSION } from "../../../packages/shared/src/lib/sync/engine/syncClient";
import {
    FixtureMediaRowSchema,
    syncRowsOfPlayable,
    type FixtureMediaRow,
} from "./syncCatalogRows";

/** What a spec seeds: library rows are the user's, the others the catalog's. */
export interface FixtureSyncSeed {
    library?: dto.SyncLibraryRow[];
    collections?: dto.SyncCollectionRow[];
    /** Whole songs, videos and stations; clients get them split as the backend sends them. */
    media?: FixtureMediaRow[];
    /** The user's likes; each media must be seeded in ``media``. */
    likes?: dto.SyncLikeRow[];
    /** Rows to delete, from any table. */
    remove?: Array<{ table: string; key: string }>;
    /** Drop every library row before adding the seeded ones. */
    replaceLibrary?: boolean;
    /** Mutation names the server refuses, as a non-OK result. */
    reject?: string[];
}

export interface FixtureSyncMutation {
    name: string;
    args: Record<string, unknown>;
    ok: boolean;
    error: string | null;
}

type Schema = {
    parse(value: unknown): unknown;
    safeParse(value: unknown): { success: boolean };
};

const ROW_SCHEMAS: Record<string, Schema> = {
    [SYNC_TABLES.library]: dto.SyncLibraryRowSchema,
    [SYNC_TABLES.collections]: dto.SyncCollectionRowSchema,
    [SYNC_TABLES.media]: FixtureMediaRowSchema,
    [SYNC_TABLES.likes]: dto.SyncLikeRowSchema,
};

/** The tables clients hold: the seeded ones, plus the catalog rows media point at. */
const CLIENT_TABLES = [
    ...Object.keys(ROW_SCHEMAS),
    SYNC_TABLES.albums,
    SYNC_TABLES.artists,
];

/** The args DTO the backend's ``@sync_mutation`` handler validates. */
const ARGS_SCHEMAS: Record<string, Schema> = {
    [SYNC_MUTATIONS.playlistRename]: dto.SyncPlaylistRenameArgsSchema,
    [SYNC_MUTATIONS.playlistCreate]: dto.SyncPlaylistCreateArgsSchema,
    [SYNC_MUTATIONS.playlistAddMedia]: dto.SyncPlaylistMediaArgsSchema,
    [SYNC_MUTATIONS.playlistRemoveMedia]: dto.SyncPlaylistMediaArgsSchema,
    [SYNC_MUTATIONS.playlistDelete]: dto.SyncPlaylistDeleteArgsSchema,
    [SYNC_MUTATIONS.playlistReorder]: dto.SyncPlaylistReorderArgsSchema,
    [SYNC_MUTATIONS.playlistSetDisabled]: dto.SyncPlaylistSetDisabledArgsSchema,
    [SYNC_MUTATIONS.playlistAddContributor]:
        dto.SyncPlaylistAddContributorArgsSchema,
    [SYNC_MUTATIONS.playlistRemoveContributor]:
        dto.SyncPlaylistRemoveContributorArgsSchema,
    [SYNC_MUTATIONS.libraryAdd]: dto.SyncLibraryMediaArgsSchema,
    [SYNC_MUTATIONS.libraryRemove]: dto.SyncLibraryMediaArgsSchema,
    [SYNC_MUTATIONS.likeAdd]: dto.SyncLikeMediaArgsSchema,
    [SYNC_MUTATIONS.likeRemove]: dto.SyncLikeMediaArgsSchema,
};

const UNAUTHORIZED_CLOSE_CODE = 4001;
const REFUSED_CLOSE_CODE = 4400;

type Tables = Map<string, Map<string, unknown>>;

interface Connection {
    socket: WebSocket;
    subscriptions: Set<string>;
    /** The rows this client holds from us, as JSON, by ``table\0key``. */
    held: Map<string, string>;
    live: boolean;
}

const slot = (table: string, key: string) => `${table}\u0000${key}`;

function emptyTables(): Tables {
    return new Map(Object.keys(ROW_SCHEMAS).map((table) => [table, new Map()]));
}

function parseRow(table: string, value: unknown): unknown {
    const schema = ROW_SCHEMAS[table];
    if (!schema) throw new Error(`Unknown sync table ${table}`);
    return schema.parse(value);
}

/**
 * A minimal ``/sync/v1`` that speaks the engine's protocol over an in-memory
 * copy of the ``library``, ``collections``, ``media`` and ``likes`` tables. Every hello is
 * answered with a bootstrap; mutations run the client's own domain ``apply``
 * against the copy, so the rows they deliver are the optimistic ones, and each
 * change reaches every connection as the diff of the rows it reaches.
 */
export function createFixtureSync(options: {
    viewer: { publicId: string; username: string };
    defaults: () => FixtureSyncSeed;
    authorized: (request: IncomingMessage) => boolean;
    onProtocolError: (error: string) => void;
}) {
    const mutations = new Map(
        rockitSyncMutations(options.viewer).map((m) => [m.name, m])
    );
    const server = new WebSocketServer({ noServer: true });
    const connections = new Set<Connection>();
    const received: FixtureSyncMutation[] = [];
    let tables = emptyTables();
    let rejected = new Set<string>();
    let cursor = 0;

    function find(key: string): [string, unknown] | null {
        for (const table of [SYNC_TABLES.collections, SYNC_TABLES.media]) {
            const value = tables.get(table)!.get(key);
            if (value !== undefined) return [table, value];
        }
        return null;
    }

    /** The library, likes and subscriptions, followed through every entry. */
    function reach(subscriptions: Iterable<string>): Map<string, unknown> {
        const rows = new Map<string, unknown>();
        const queue: Array<{ table: string; key: string }> = [];
        for (const [key, row] of tables.get(SYNC_TABLES.library)!) {
            rows.set(slot(SYNC_TABLES.library, key), row);
            queue.push(...syncMediaRef((row as dto.SyncLibraryRow).type, key));
        }
        // Liked media are on the device too, as the backend's media source sends them.
        for (const [key, row] of tables.get(SYNC_TABLES.likes)!) {
            rows.set(slot(SYNC_TABLES.likes, key), row);
            queue.push({ table: SYNC_TABLES.media, key });
        }
        for (const key of subscriptions) {
            const found = find(key);
            if (found) queue.push({ table: found[0], key });
        }
        while (queue.length) {
            const { table, key } = queue.pop()!;
            const value = tables.get(table)?.get(key);
            if (value === undefined || rows.has(slot(table, key))) continue;
            rows.set(slot(table, key), value);
            if (table === SYNC_TABLES.collections)
                for (const entry of (value as dto.SyncCollectionRow).entries)
                    queue.push(...syncMediaRef(entry.type, entry.publicId));
        }
        return clientRows(rows);
    }

    /** Media as the backend sends them: split into media, album and artist rows. */
    function clientRows(rows: Map<string, unknown>): Map<string, unknown> {
        const split = new Map<string, unknown>();
        for (const [id, value] of rows) {
            if (!id.startsWith(slot(SYNC_TABLES.media, ""))) {
                split.set(id, value);
                continue;
            }
            for (const op of syncRowsOfPlayable(
                (value as FixtureMediaRow).media
            ))
                split.set(slot(op.table, op.key), op.value);
        }
        return split;
    }

    function opOf(id: string, value: unknown): dto.SyncRowOp {
        const [table, key] = id.split("\u0000");
        return dto.SyncRowOpSchema.parse({
            table,
            key,
            value: value ?? null,
        });
    }

    function send(connection: Connection, message: unknown): void {
        if (connection.socket.readyState === connection.socket.OPEN)
            connection.socket.send(JSON.stringify(message));
    }

    /** Send a connection what changed in the rows it reaches since the last send. */
    function pushChanges(connection: Connection, always = false): void {
        if (!connection.live) return;
        const now = reach(connection.subscriptions);
        const ops: dto.SyncRowOp[] = [];
        for (const [id, value] of now) {
            const json = JSON.stringify(value);
            if (connection.held.get(id) !== json) {
                ops.push(opOf(id, value));
                connection.held.set(id, json);
            }
        }
        for (const id of [...connection.held.keys()]) {
            if (now.has(id)) continue;
            ops.push(opOf(id, null));
            connection.held.delete(id);
        }
        if (ops.length || always)
            send(
                connection,
                dto.SyncChangesMessageSchema.parse({ cursor, ops })
            );
    }

    function changed(mutator?: Connection): void {
        cursor += 1;
        for (const connection of connections)
            pushChanges(connection, connection === mutator);
    }

    function bootstrap(connection: Connection): void {
        const rows = reach(connection.subscriptions);
        const totals = Object.fromEntries(
            CLIENT_TABLES.map((table) => [table, 0])
        );
        connection.held.clear();
        const ops: dto.SyncRowOp[] = [];
        for (const [id, value] of rows) {
            totals[id.split("\u0000")[0]] += 1;
            connection.held.set(id, JSON.stringify(value));
            ops.push(opOf(id, value));
        }
        send(
            connection,
            dto.SyncWelcomeMessageSchema.parse({
                protocol: SYNC_PROTOCOL_VERSION,
                schemaVersion: ROCKIT_SYNC_SCHEMA_VERSION,
                mode: "bootstrap",
            })
        );
        send(connection, dto.SyncBootstrapBeginMessageSchema.parse({ totals }));
        send(
            connection,
            dto.SyncBootstrapRowsMessageSchema.parse({ ops, sent: ops.length })
        );
        send(connection, dto.SyncBootstrapEndMessageSchema.parse({ cursor }));
        connection.live = true;
    }

    /** Run a mutation's domain ``apply`` on a copy; keep it only if every row stays valid. */
    function mutate(
        connection: Connection,
        request: dto.SyncMutateRequest
    ): void {
        const result = (ok: boolean, error: string | null = null) => {
            received.push({
                name: request.name,
                args: request.args,
                ok,
                error,
            });
            send(
                connection,
                dto.SyncMutationResultMessageSchema.parse({
                    mutationId: request.mutationId,
                    ok,
                    cursor: ok ? cursor + 1 : null,
                    error,
                })
            );
            if (ok) changed(connection);
        };
        const mutation = mutations.get(request.name);
        const args = ARGS_SCHEMAS[request.name];
        if (!mutation || !args) return result(false, "SYNC_MUTATION_UNKNOWN");
        if (rejected.has(request.name))
            return result(false, "SYNC_MUTATION_REJECTED");
        if (!args.safeParse(request.args).success)
            return result(false, "SYNC_MUTATION_INVALID");
        const draft: Tables = new Map(
            [...tables].map(([name, rows]) => [name, new Map(rows)])
        );
        try {
            mutation.apply(
                {
                    get: <T>(table: string, key: string) =>
                        draft.get(table)?.get(key) as T | undefined,
                    put: (table, key, value) => {
                        draft.get(table)!.set(key, parseRow(table, value));
                    },
                    delete: (table, key) => {
                        draft.get(table)?.delete(key);
                    },
                },
                request.args
            );
        } catch (error) {
            options.onProtocolError(`sync ${request.name}: ${String(error)}`);
            return result(false, "SYNC_MUTATION_FAILED");
        }
        tables = draft;
        result(true);
    }

    function answerRows(connection: Connection, publicIds: string[]): void {
        const ops: dto.SyncRowOp[] = [];
        const rows = new Map<string, unknown>();
        for (const key of publicIds) {
            const found = find(key);
            if (found) rows.set(slot(found[0], key), found[1]);
        }
        for (const [id, value] of clientRows(rows)) ops.push(opOf(id, value));
        send(connection, dto.SyncChangesMessageSchema.parse({ cursor, ops }));
    }

    server.on("connection", (socket) => {
        const connection: Connection = {
            socket,
            subscriptions: new Set(),
            held: new Map(),
            live: false,
        };
        connections.add(connection);
        socket.on("close", () => connections.delete(connection));
        socket.on("message", (data) => {
            try {
                const message = JSON.parse(data.toString()) as {
                    type?: unknown;
                };
                if (!connection.live && message.type !== "hello")
                    throw new Error("sync message before hello");
                switch (message.type) {
                    case "hello": {
                        const hello = dto.SyncHelloRequestSchema.parse(message);
                        if (hello.protocol !== SYNC_PROTOCOL_VERSION) {
                            send(
                                connection,
                                dto.SyncErrorMessageSchema.parse({
                                    code: "SYNC_PROTOCOL_UNSUPPORTED",
                                    message: "Unsupported protocol",
                                })
                            );
                            socket.close(
                                REFUSED_CLOSE_CODE,
                                "SYNC_PROTOCOL_UNSUPPORTED"
                            );
                            return;
                        }
                        connection.subscriptions = new Set(hello.subscriptions);
                        bootstrap(connection);
                        return;
                    }
                    case "mutate":
                        return mutate(
                            connection,
                            dto.SyncMutateRequestSchema.parse(message)
                        );
                    case "subscribe": {
                        const { publicIds } =
                            dto.SyncSubscribeRequestSchema.parse(message);
                        for (const id of publicIds)
                            connection.subscriptions.add(id);
                        return pushChanges(connection, true);
                    }
                    case "unsubscribe": {
                        const { publicIds } =
                            dto.SyncUnsubscribeRequestSchema.parse(message);
                        for (const id of publicIds)
                            connection.subscriptions.delete(id);
                        // The client forgets rows it no longer reaches on its own.
                        connection.held = new Map(
                            [...reach(connection.subscriptions)].map(
                                ([id, value]) => [id, JSON.stringify(value)]
                            )
                        );
                        return;
                    }
                    case "fetch":
                        return answerRows(
                            connection,
                            dto.SyncFetchRequestSchema.parse(message).publicIds
                        );
                    default:
                        throw new Error(
                            `unknown sync message ${String(message.type)}`
                        );
                }
            } catch (error) {
                options.onProtocolError(`sync: ${String(error)}`);
            }
        });
    });

    function seed(input: FixtureSyncSeed, notify = true): void {
        const next: Tables = new Map(
            [...tables].map(([name, rows]) => [name, new Map(rows)])
        );
        if (input.replaceLibrary) next.get(SYNC_TABLES.library)!.clear();
        for (const { table, key } of input.remove ?? [])
            next.get(table)?.delete(key);
        const puts: Array<[string, Array<{ publicId: string }> | undefined]> = [
            [SYNC_TABLES.collections, input.collections],
            [SYNC_TABLES.media, input.media],
            [SYNC_TABLES.library, input.library],
            [SYNC_TABLES.likes, input.likes],
        ];
        for (const [table, rows] of puts)
            for (const row of rows ?? [])
                next.get(table)!.set(row.publicId, parseRow(table, row));
        tables = next;
        if (input.reject) rejected = new Set(input.reject);
        if (notify) changed();
    }

    return {
        /** Take an HTTP upgrade to ``/sync/v1``. */
        handleUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer) {
            server.handleUpgrade(request, socket, head, (ws) => {
                if (!options.authorized(request)) {
                    // Accepted, then closed: browsers see a refused handshake as 1006.
                    ws.close(UNAUTHORIZED_CLOSE_CODE, "Not logged in");
                    return;
                }
                server.emit("connection", ws, request);
            });
        },
        seed,
        /** Restore the default rows; connected clients are sent the difference. */
        reset() {
            tables = emptyTables();
            rejected = new Set();
            received.length = 0;
            seed(options.defaults());
        },
        state: () => ({
            cursor,
            connections: [...connections].filter((c) => c.live).length,
            mutations: received,
            tables: Object.fromEntries(
                [...tables].map(([name, rows]) => [name, [...rows.values()]])
            ),
        }),
        close() {
            for (const connection of connections) connection.socket.terminate();
            server.close();
        },
    };
}
