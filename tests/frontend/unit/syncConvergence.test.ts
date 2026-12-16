import { describe, expect, it } from "vitest";
import { rockitSyncMutations } from "../../../packages/shared/src/lib/sync/domain/mutations/rockitSyncMutations";
import {
    ROCKIT_SYNC_SCHEMA_VERSION,
    ROCKIT_SYNC_TABLES,
} from "../../../packages/shared/src/lib/sync/domain/rockitSyncSchema";
import { MemorySyncStorage } from "../../../packages/shared/src/lib/sync/engine/memorySyncStorage";
import { SyncClient } from "../../../packages/shared/src/lib/sync/engine/syncClient";
import type { SyncSocket } from "../../../packages/shared/src/models/interfaces/syncEngine";

/**
 * Rebase convergence: whatever the interleaving of local mutations, other
 * devices' changes, rejections, delayed messages and dropped connections, a
 * client that has drained every message holds exactly the server's rows and
 * no pending mutations.
 *
 * Each run is one seed of a deterministic random walk against a model server
 * with a change log, idempotent mutation ids and random rejections.
 */

const SEEDS = 300;
const STEPS = 80;
const PLAYLISTS = ["pl1", "pl2"];
const SONGS = ["s1", "s2", "s3", "s4"];
const ADDED = "2026-01-01T00:00:00Z";
const VIEWER = { publicId: "user-1", username: "user-1" };

/** mulberry32: a small seeded generator, so a failing seed can be replayed. */
function random(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

interface Playlist {
    name: string;
    entries: string[];
}

function collectionRow(publicId: string, playlist: Playlist) {
    return {
        publicId,
        summary: {
            type: "playlist",
            description: null,
            provider: "Rockit",
            publicId,
            url: `/playlist/${publicId}`,
            providerUrl: "",
            name: playlist.name,
            contributors: [],
            imageUrl: "",
            owner: {
                type: "artist",
                genre: null,
                provider: "Core",
                publicId: VIEWER.publicId,
                url: "",
                providerUrl: "",
                name: VIEWER.username,
                imageUrl: "",
                dominantColor: "",
            },
            playableCount: playlist.entries.length,
        },
        entries: playlist.entries.map((entry) => ({
            publicId: entry,
            type: "song",
            addedAt: ADDED,
        })),
    };
}

const libraryRow = (publicId: string, type: string) => ({
    publicId,
    type,
    addedAt: ADDED,
});

type Message = Record<string, unknown>;

class ModelSocket implements SyncSocket {
    readyState = 0;
    onopen: ((event: unknown) => void) | null = null;
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onclose: ((event: { code: number; reason: string }) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    /** Client to server, in order, until the server reads them. */
    readonly outbox: Message[] = [];

    send(data: string): void {
        this.outbox.push(JSON.parse(data) as Message);
    }
    close(code = 1000, reason = ""): void {
        if (this.readyState === 3) return;
        this.readyState = 3;
        this.onclose?.({ code, reason });
    }
}

/**
 * The server: authoritative playlists, a change log of which playlist changed
 * at each cursor, and the ids of mutations it applied.
 */
class ModelServer {
    cursor = 1;
    readonly playlists = new Map<string, Playlist>(
        PLAYLISTS.map((id) => [id, { name: `Start ${id}`, entries: [] }])
    );
    private readonly log: Array<{ cursor: number; playlist: string }> = [];
    private readonly applied = new Set<string>();
    /** Server to client, in order, for the current connection. */
    inbox: Message[] = [];
    socket: ModelSocket | null = null;

    constructor(private readonly next: () => number) {}

    connect(socket: ModelSocket): void {
        this.socket = socket;
        this.inbox = [];
        socket.readyState = 1;
        socket.onopen?.({});
    }

    /** Lose the connection: messages in flight either way are gone. */
    drop(): void {
        const socket = this.socket;
        this.socket = null;
        this.inbox = [];
        if (socket) {
            socket.outbox.length = 0;
            socket.close(1006, "network");
        }
    }

    /** Read one message the client sent. */
    receive(): void {
        const message = this.socket?.outbox.shift();
        if (!message) return;
        if (message.type === "hello")
            this.hello(message.cursor as number | null);
        if (message.type === "mutate") this.mutate(message);
    }

    /** Deliver one message to the client. */
    deliver(): void {
        const message = this.inbox.shift();
        if (message && this.socket?.readyState === 1)
            this.socket.onmessage?.({ data: JSON.stringify(message) });
    }

    /** Another device of the same user changes a playlist. */
    external(): void {
        const playlist = pick(this.next, PLAYLISTS);
        const current = this.playlists.get(playlist)!;
        const song = pick(this.next, SONGS);
        if (this.next() < 0.5)
            this.write(playlist, {
                ...current,
                name: `Elsewhere ${this.cursor}`,
            });
        else if (current.entries.includes(song))
            this.write(playlist, {
                ...current,
                entries: current.entries.filter((entry) => entry !== song),
            });
        else
            this.write(playlist, {
                ...current,
                entries: [...current.entries, song],
            });
    }

    private hello(cursor: number | null): void {
        if (cursor === null) {
            this.send({
                type: "welcome",
                protocol: 1,
                schemaVersion: ROCKIT_SYNC_SCHEMA_VERSION,
                mode: "bootstrap",
            });
            const ops = [
                ...PLAYLISTS.map((id) => ({
                    table: "library",
                    key: id,
                    value: libraryRow(id, "playlist"),
                })),
                ...SONGS.map((id) => ({
                    table: "library",
                    key: id,
                    value: libraryRow(id, "song"),
                })),
                ...this.collectionOps(PLAYLISTS),
            ];
            this.send({ type: "bootstrap_begin", totals: { all: ops.length } });
            this.send({ type: "bootstrap_rows", sent: ops.length, ops });
            this.send({ type: "bootstrap_end", cursor: this.cursor });
            return;
        }
        this.send({
            type: "welcome",
            protocol: 1,
            schemaVersion: ROCKIT_SYNC_SCHEMA_VERSION,
            mode: "catchup",
        });
        const changed = [
            ...new Set(
                this.log
                    .filter((entry) => entry.cursor > cursor)
                    .map((entry) => entry.playlist)
            ),
        ];
        if (this.cursor > cursor)
            this.send({
                type: "changes",
                cursor: this.cursor,
                ops: this.collectionOps(changed),
            });
    }

    private mutate(message: Message): void {
        const id = message.mutationId as string;
        if (this.applied.has(id)) {
            // A resend of a mutation already applied: answer, but do not run it.
            this.send({
                type: "mutation_result",
                mutationId: id,
                ok: true,
                cursor: this.cursor,
            });
            return;
        }
        const args = message.args as Record<string, string>;
        const playlistId = args.publicId ?? args.playlistPublicId;
        const current = this.playlists.get(playlistId);
        let next: Playlist | null = null;
        if (current && this.next() >= 0.2) {
            if (message.name === "playlist.rename" && args.name.trim())
                next = { ...current, name: args.name.trim() };
            if (
                message.name === "playlist.addMedia" &&
                !current.entries.includes(args.mediaPublicId)
            )
                next = {
                    ...current,
                    entries: [...current.entries, args.mediaPublicId],
                };
            if (message.name === "playlist.removeMedia")
                next = {
                    ...current,
                    entries: current.entries.filter(
                        (entry) => entry !== args.mediaPublicId
                    ),
                };
        }
        if (!next) {
            this.send({
                type: "mutation_result",
                mutationId: id,
                ok: false,
                error: "SYNC_MODEL_REJECTED",
            });
            return;
        }
        this.applied.add(id);
        // Like the real server: the answer goes out first, the change follows
        // when the connection next reads the log.
        const cursor = this.cursor + 1;
        this.send({
            type: "mutation_result",
            mutationId: id,
            ok: true,
            cursor,
        });
        this.write(playlistId, next);
    }

    private write(playlist: string, value: Playlist): void {
        this.cursor += 1;
        this.playlists.set(playlist, value);
        this.log.push({ cursor: this.cursor, playlist });
        this.send({
            type: "changes",
            cursor: this.cursor,
            ops: this.collectionOps([playlist]),
        });
    }

    private collectionOps(playlists: string[]) {
        return playlists.map((id) => ({
            table: "collections",
            key: id,
            value: collectionRow(id, this.playlists.get(id)!),
        }));
    }

    private send(message: Message): void {
        if (this.socket) this.inbox.push(message);
    }
}

function pick<T>(next: () => number, items: readonly T[]): T {
    return items[Math.floor(next() * items.length)];
}

function localMutation(client: SyncClient, next: () => number, step: number) {
    const playlist = pick(next, PLAYLISTS);
    const song = pick(next, SONGS);
    const kind = next();
    if (kind < 0.4)
        client.mutate("playlist.rename", {
            publicId: playlist,
            // Some names are blank, which the server rejects.
            name: next() < 0.15 ? "   " : `Local ${step}`,
        });
    else if (kind < 0.7)
        client.mutate("playlist.addMedia", {
            playlistPublicId: playlist,
            mediaPublicId: song,
            at: ADDED,
        });
    else
        client.mutate("playlist.removeMedia", {
            playlistPublicId: playlist,
            mediaPublicId: song,
        });
}

async function run(seed: number): Promise<void> {
    const next = random(seed);
    const server = new ModelServer(next);
    let socket: ModelSocket | null = null;
    const client = new SyncClient({
        url: "ws://model/sync/v1",
        schemaVersion: ROCKIT_SYNC_SCHEMA_VERSION,
        storage: new MemorySyncStorage(),
        tables: ROCKIT_SYNC_TABLES,
        mutations: rockitSyncMutations(VIEWER),
        createSocket: () => (socket = new ModelSocket()),
    });
    await client.start();
    server.connect(socket!);
    const drain = () => {
        for (let guard = 0; guard < 10_000; guard++) {
            if (socket?.outbox.length) server.receive();
            else if (server.inbox.length) server.deliver();
            else return;
        }
        throw new Error("Messages never stopped");
    };
    drain();

    for (let step = 0; step < STEPS; step++) {
        const action = next();
        if (action < 0.3) localMutation(client, next, step);
        else if (action < 0.5) server.receive();
        else if (action < 0.75) server.deliver();
        else if (action < 0.88) server.external();
        else if (action < 0.95) {
            server.drop();
        } else if (!server.socket) {
            client.reconnectNow();
            server.connect(socket!);
        }
    }

    if (!server.socket) {
        client.reconnectNow();
        server.connect(socket!);
    }
    drain();

    expect(client.status.get().pendingMutations).toBe(0);
    expect(client.status.get().cursor).toBe(server.cursor);
    for (const id of PLAYLISTS)
        expect(client.store.get("collections", id)).toEqual(
            collectionRow(id, server.playlists.get(id)!)
        );
    expect(client.store.list("collections")).toHaveLength(PLAYLISTS.length);
    client.stop();
}

describe("rebase convergence", () => {
    it(`ends equal to the server for ${SEEDS} random interleavings`, async () => {
        for (let seed = 1; seed <= SEEDS; seed++) {
            try {
                await run(seed);
            } catch (error) {
                throw new Error(
                    `Seed ${seed} diverged: ${error instanceof Error ? error.message : String(error)}`,
                    { cause: error }
                );
            }
        }
    });
});
