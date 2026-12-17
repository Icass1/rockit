import { beforeEach, describe, expect, it, vi } from "vitest";
import { SyncCollectionRowSchema } from "../../../packages/shared/src/dto";
import { bookmarkCommands } from "../../../packages/shared/src/lib/sync/domain/commands/bookmarkCommands";
import { rockitSyncMutations } from "../../../packages/shared/src/lib/sync/domain/mutations/rockitSyncMutations";
import {
    ROCKIT_SYNC_SCHEMA_VERSION,
    ROCKIT_SYNC_TABLES,
} from "../../../packages/shared/src/lib/sync/domain/rockitSyncSchema";
import { selectMediaBookmarks } from "../../../packages/shared/src/lib/sync/domain/selectors/bookmarkSelectors";
import {
    collectionMatchesSearch,
    syncSearchTerms,
} from "../../../packages/shared/src/lib/sync/domain/selectors/librarySearch";
import { MemorySyncStorage } from "../../../packages/shared/src/lib/sync/engine/memorySyncStorage";
import { SyncClient } from "../../../packages/shared/src/lib/sync/engine/syncClient";
import { defineSyncEvent } from "../../../packages/shared/src/lib/sync/engine/syncDefinitions";
import type {
    SyncLogger,
    SyncMutation,
    SyncSocket,
    SyncStorageWrite,
} from "../../../packages/shared/src/models/interfaces/syncEngine";

class FakeSocket implements SyncSocket {
    readyState = 0;
    sent: Array<Record<string, unknown>> = [];
    onopen: ((event: unknown) => void) | null = null;
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onclose: ((event: { code: number; reason: string }) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;

    send(data: string): void {
        this.sent.push(JSON.parse(data) as Record<string, unknown>);
    }
    close(code = 1000, reason = ""): void {
        this.readyState = 3;
        this.onclose?.({ code, reason });
    }
    open(): void {
        this.readyState = 1;
        this.onopen?.({});
    }
    receive(message: Record<string, unknown>): void {
        this.onmessage?.({ data: JSON.stringify(message) });
    }
    sentOfType(type: string): Array<Record<string, unknown>> {
        return this.sent.filter((message) => message.type === type);
    }
}

const ADDED = "2026-01-01T00:00:00Z";
const VIEWER = { publicId: "user-1", username: "user-1" };

function playlistRow(name: string, entries: string[] = []) {
    return {
        publicId: "pl1",
        summary: {
            type: "playlist",
            description: null,
            provider: "Rockit",
            publicId: "pl1",
            url: "/playlist/pl1",
            providerUrl: "",
            name,
            contributors: [],
            imageUrl: "",
            owner: {
                type: "artist",
                provider: "Core",
                publicId: "u1",
                url: "",
                providerUrl: "",
                name: "me",
                imageUrl: "",
                dominantColor: "",
            },
            playableCount: entries.length,
        },
        entries: entries.map((publicId) => ({
            publicId,
            type: "song",
            addedAt: ADDED,
        })),
    };
}

function op(table: string, key: string, value: unknown) {
    return { table, key, value };
}

let ids = 0;
async function setup(
    storage = new MemorySyncStorage(),
    schemaVersion = ROCKIT_SYNC_SCHEMA_VERSION,
    extra: {
        mutations?: SyncMutation[];
        outboxIntervalMs?: number;
        now?: () => number;
        logger?: SyncLogger;
    } = {}
) {
    const sockets: FakeSocket[] = [];
    const client = new SyncClient({
        url: "ws://test/sync/v1",
        schemaVersion,
        storage,
        tables: ROCKIT_SYNC_TABLES,
        mutations: [...rockitSyncMutations(VIEWER), ...(extra.mutations ?? [])],
        outboxIntervalMs: extra.outboxIntervalMs,
        now: extra.now,
        logger: extra.logger,
        createSocket: () => {
            const socket = new FakeSocket();
            sockets.push(socket);
            return socket;
        },
        createId: () => `m${++ids}`,
    });
    await client.start();
    const socket = sockets[sockets.length - 1];
    socket.open();
    return { client, socket, sockets, storage };
}

function bootstrap(socket: FakeSocket, cursor = 10, serverSchema = 1) {
    socket.receive({
        type: "welcome",
        protocol: 1,
        schemaVersion: serverSchema,
        mode: "bootstrap",
    });
    socket.receive({
        type: "bootstrap_begin",
        totals: { library: 1, collections: 1, media: 0 },
    });
    socket.receive({
        type: "bootstrap_rows",
        sent: 1,
        ops: [
            op("library", "pl1", {
                publicId: "pl1",
                type: "playlist",
                addedAt: ADDED,
            }),
        ],
    });
    socket.receive({
        type: "bootstrap_rows",
        sent: 2,
        ops: [op("collections", "pl1", playlistRow("Old"))],
    });
    socket.receive({ type: "bootstrap_end", cursor });
}

type Row = ReturnType<typeof playlistRow>;
const nameOf = (client: SyncClient) =>
    client.store.get<Row>("collections", "pl1")?.summary.name;

describe("SyncClient", () => {
    beforeEach(() => {
        ids = 0;
    });

    it("bootstraps into a staging area and reports progress", async () => {
        const { client, socket } = await setup();
        expect(socket.sentOfType("hello")[0]).toMatchObject({
            cursor: null,
            protocol: 1,
        });
        socket.receive({
            type: "welcome",
            protocol: 1,
            schemaVersion: 1,
            mode: "bootstrap",
        });
        socket.receive({
            type: "bootstrap_begin",
            totals: { library: 1, collections: 1 },
        });
        socket.receive({
            type: "bootstrap_rows",
            sent: 1,
            ops: [op("collections", "pl1", playlistRow("Old"))],
        });
        expect(client.status.get().progress).toBe(0.5);
        expect(nameOf(client)).toBeUndefined();
        socket.receive({ type: "bootstrap_end", cursor: 10 });
        expect(nameOf(client)).toBe("Old");
        expect(client.status.get()).toMatchObject({
            phase: "live",
            hasData: true,
            cursor: 10,
        });
    });

    it("renders from storage before the network and resumes from its cursor", async () => {
        const first = await setup();
        bootstrap(first.socket, 42);
        first.client.stop();
        await first.client.flush();

        const { client, socket } = await setup(first.storage);
        expect(nameOf(client)).toBe("Old");
        expect(client.status.get().hasData).toBe(true);
        expect(socket.sentOfType("hello")[0]).toMatchObject({ cursor: 42 });
    });

    it("bootstraps once from a newer server schema, then catches up", async () => {
        const newer = ROCKIT_SYNC_SCHEMA_VERSION + 1;
        const first = await setup();
        expect(first.socket.sentOfType("hello")[0]).toMatchObject({
            schemaVersion: ROCKIT_SYNC_SCHEMA_VERSION,
        });
        bootstrap(first.socket, 42, newer);
        first.client.stop();
        await first.client.flush();

        // Sending the schema the rows arrived in lets the server catch up
        // instead of bootstrapping this older client on every connection.
        const { socket } = await setup(first.storage);
        expect(socket.sentOfType("hello")[0]).toMatchObject({
            schemaVersion: newer,
            cursor: 42,
        });
    });

    it("discards a copy stored by a build with another schema", async () => {
        const first = await setup();
        bootstrap(first.socket, 42);
        first.client.stop();
        await first.client.flush();

        const updated = ROCKIT_SYNC_SCHEMA_VERSION + 1;
        const { client, socket } = await setup(first.storage, updated);
        expect(nameOf(client)).toBeUndefined();
        expect(client.status.get().hasData).toBe(false);
        expect(socket.sentOfType("hello")[0]).toMatchObject({
            schemaVersion: updated,
            cursor: null,
        });
    });

    it("applies a mutation at once and undoes it when the server rejects it", async () => {
        const { client, socket } = await setup();
        bootstrap(socket);
        const id = client.mutate("playlist.rename", {
            publicId: "pl1",
            name: "New",
        });
        expect(nameOf(client)).toBe("New");
        expect(socket.sentOfType("mutate")[0]).toMatchObject({
            mutationId: id,
            name: "playlist.rename",
        });
        socket.receive({
            type: "mutation_result",
            mutationId: id,
            ok: false,
            error: "SYNC_PLAYLIST_FORBIDDEN",
        });
        expect(nameOf(client)).toBe("Old");
        expect(client.rejections.get()).toMatchObject({
            mutationId: id,
            error: "SYNC_PLAYLIST_FORBIDDEN",
        });
        expect(client.status.get().pendingMutations).toBe(0);
    });

    it("reports diagnostics: phase, cursor, pending, round trip and rows", async () => {
        let clock = 1000;
        const { client, socket } = await setup(
            new MemorySyncStorage(),
            ROCKIT_SYNC_SCHEMA_VERSION,
            { now: () => clock }
        );
        bootstrap(socket, 10);
        expect(client.diagnostics()).toEqual({
            phase: "live",
            cursor: 10,
            pendingMutations: 0,
            roundTripMs: null,
            rows: {
                library: 1,
                collections: 1,
                media: 0,
                likes: 0,
                albums: 0,
                artists: 0,
                bookmarks: 0,
            },
        });
        const id = client.mutate("playlist.rename", {
            publicId: "pl1",
            name: "New",
        });
        expect(client.diagnostics().pendingMutations).toBe(1);
        clock += 42;
        socket.receive({
            type: "mutation_result",
            mutationId: id,
            ok: true,
            cursor: 11,
        });
        expect(client.diagnostics().roundTripMs).toBe(42);
    });

    it("keeps an accepted mutation on top of older server data until its change arrives", async () => {
        const { client, socket } = await setup();
        bootstrap(socket, 10);
        const id = client.mutate("playlist.rename", {
            publicId: "pl1",
            name: "New",
        });
        socket.receive({
            type: "mutation_result",
            mutationId: id,
            ok: true,
            cursor: 12,
        });
        // An unrelated, older change re-sends the playlist with its old name.
        socket.receive({
            type: "changes",
            cursor: 11,
            ops: [op("collections", "pl1", playlistRow("Old", ["s1"]))],
        });
        expect(nameOf(client)).toBe("New");
        expect(client.status.get().pendingMutations).toBe(1);
        socket.receive({
            type: "changes",
            cursor: 12,
            ops: [op("collections", "pl1", playlistRow("New", ["s1"]))],
        });
        expect(nameOf(client)).toBe("New");
        expect(client.status.get().pendingMutations).toBe(0);
    });

    it("lets another client's later edit win once the mutation is settled", async () => {
        const { client, socket } = await setup();
        bootstrap(socket, 10);
        const id = client.mutate("playlist.rename", {
            publicId: "pl1",
            name: "Mine",
        });
        socket.receive({
            type: "changes",
            cursor: 11,
            ops: [op("collections", "pl1", playlistRow("Mine"))],
        });
        socket.receive({
            type: "mutation_result",
            mutationId: id,
            ok: true,
            cursor: 11,
        });
        socket.receive({
            type: "changes",
            cursor: 13,
            ops: [op("collections", "pl1", playlistRow("Phone"))],
        });
        expect(nameOf(client)).toBe("Phone");
    });

    it("queues mutations while offline and sends them after reconnecting", async () => {
        const { client, socket, sockets } = await setup();
        bootstrap(socket);
        socket.close(1006, "network");
        expect(client.status.get().phase).toBe("offline");
        client.mutate("playlist.rename", { publicId: "pl1", name: "Offline" });
        expect(nameOf(client)).toBe("Offline");
        client.reconnectNow();
        const next = sockets[sockets.length - 1];
        expect(next).not.toBe(socket);
        next.open();
        expect(next.sentOfType("hello")[0]).toMatchObject({ cursor: 10 });
        next.receive({
            type: "welcome",
            protocol: 1,
            schemaVersion: 1,
            mode: "catchup",
        });
        expect(next.sentOfType("mutate")).toHaveLength(1);
    });

    it("keeps a mutation made while stopped when it starts again", async () => {
        const { client, socket, sockets } = await setup();
        bootstrap(socket);
        client.stop();
        client.mutate("playlist.rename", { publicId: "pl1", name: "Away" });
        await client.start();
        expect(nameOf(client)).toBe("Away");
        expect(client.status.get().pendingMutations).toBe(1);
        const next = sockets[sockets.length - 1];
        next.open();
        next.receive({
            type: "welcome",
            protocol: 1,
            schemaVersion: 1,
            mode: "catchup",
        });
        expect(next.sentOfType("mutate")).toMatchObject([
            { name: "playlist.rename", args: { name: "Away" } },
        ]);
    });

    it("fetches rows that new rows reference but the device lacks", async () => {
        const { socket } = await setup();
        bootstrap(socket);
        socket.receive({
            type: "changes",
            cursor: 11,
            ops: [op("collections", "pl1", playlistRow("Old", ["s1", "s2"]))],
        });
        expect(socket.sentOfType("fetch")).toEqual([
            { type: "fetch", publicIds: ["s1", "s2"] },
        ]);
    });

    it("reports a rejected session and reconnects only when asked", async () => {
        const { client, socket, sockets } = await setup();
        socket.close(4001, "Invalid session");
        expect(client.status.get().phase).toBe("unauthorized");
        client.reconnectNow();
        expect(sockets).toHaveLength(2);
    });

    it("stops retrying when the server no longer speaks its protocol", async () => {
        vi.useFakeTimers();
        try {
            const { client, socket, sockets } = await setup();
            socket.receive({
                type: "error",
                code: "SYNC_PROTOCOL_UNSUPPORTED",
                message: "Unsupported protocol",
            });
            socket.close(4400, "SYNC_PROTOCOL_UNSUPPORTED");
            expect(client.status.get()).toMatchObject({
                phase: "unsupported",
                error: "SYNC_PROTOCOL_UNSUPPORTED",
            });
            await vi.advanceTimersByTimeAsync(60_000);
            expect(sockets).toHaveLength(1);
        } finally {
            vi.useRealTimers();
        }
    });

    it("keeps retrying other refusals, such as an unavailable engine", async () => {
        vi.useFakeTimers();
        try {
            const { client, socket, sockets } = await setup();
            socket.close(4400, "SYNC_UNAVAILABLE");
            expect(client.status.get().phase).toBe("offline");
            await vi.advanceTimersByTimeAsync(60_000);
            expect(sockets.length).toBeGreaterThan(1);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("SyncClient subscriptions", () => {
    it("fetches a subscription made before the socket opened", async () => {
        const storage = new MemorySyncStorage();
        const first = await setup(storage);
        bootstrap(first.socket);
        first.client.stop();
        await first.client.flush();

        const sockets: FakeSocket[] = [];
        const client = new SyncClient({
            url: "ws://test/sync/v1",
            schemaVersion: ROCKIT_SYNC_SCHEMA_VERSION,
            storage,
            tables: ROCKIT_SYNC_TABLES,
            mutations: rockitSyncMutations(VIEWER),
            createSocket: () => {
                const socket = new FakeSocket();
                sockets.push(socket);
                return socket;
            },
        });
        await client.start();
        client.subscribe(["album9"]);
        const socket = sockets[0];
        expect(socket.sent).toHaveLength(0);
        socket.open();
        expect(socket.sentOfType("hello")[0]).toMatchObject({
            subscriptions: ["album9"],
        });
        socket.receive({
            type: "welcome",
            protocol: 1,
            schemaVersion: 1,
            mode: "catchup",
        });
        expect(socket.sentOfType("fetch")).toEqual([
            { type: "fetch", publicIds: ["album9"] },
        ]);
    });
});

describe("SyncClient playlist mutations", () => {
    beforeEach(() => {
        ids = 0;
    });

    const entriesOf = (client: SyncClient, key = "pl1") =>
        client.store
            .get<Row>("collections", key)
            ?.entries.map((entry) => [entry.publicId, entry.type]);

    function addSongToLibrary(socket: FakeSocket, publicId: string) {
        socket.receive({
            type: "changes",
            cursor: 11,
            ops: [
                op("library", publicId, {
                    publicId,
                    type: "song",
                    addedAt: ADDED,
                }),
            ],
        });
    }

    it("shows a new playlist in the library at once and owned by the viewer", async () => {
        const { client, socket } = await setup();
        bootstrap(socket);
        const id = client.mutate("playlist.create", {
            publicId: "new1",
            name: "  Road trip ",
            at: "2026-02-01T00:00:00Z",
        });
        const row = client.store.get<Row>("collections", "new1");
        expect(row?.summary.name).toBe("Road trip");
        expect(row?.summary.owner.publicId).toBe(VIEWER.publicId);
        expect(row?.entries).toEqual([]);
        expect(client.store.get("library", "new1")).toMatchObject({
            type: "playlist",
            addedAt: "2026-02-01T00:00:00Z",
        });
        expect(socket.sentOfType("mutate")[0]).toMatchObject({
            name: "playlist.create",
            args: { publicId: "new1", name: "  Road trip " },
        });

        socket.receive({
            type: "mutation_result",
            mutationId: id,
            ok: false,
            error: "SYNC_PUBLIC_ID_TAKEN",
        });
        expect(client.store.get("collections", "new1")).toBeUndefined();
        expect(client.store.get("library", "new1")).toBeUndefined();
    });

    it("adds a media once, with the type of the row that holds it", async () => {
        const { client, socket } = await setup();
        bootstrap(socket);
        addSongToLibrary(socket, "s1");
        const args = {
            playlistPublicId: "pl1",
            mediaPublicId: "s1",
            at: "2026-02-01T00:00:00Z",
        };
        client.mutate("playlist.addMedia", args);
        client.mutate("playlist.addMedia", args);
        expect(entriesOf(client)).toEqual([["s1", "song"]]);
        // A playlist never holds itself, and unknown media wait for the server.
        client.mutate("playlist.addMedia", { ...args, mediaPublicId: "pl1" });
        client.mutate("playlist.addMedia", { ...args, mediaPublicId: "nope" });
        expect(entriesOf(client)).toEqual([["s1", "song"]]);
    });

    it("removes every entry of a media and restores them when rejected", async () => {
        const { client, socket } = await setup();
        bootstrap(socket);
        socket.receive({
            type: "changes",
            cursor: 11,
            ops: [
                op(
                    "collections",
                    "pl1",
                    playlistRow("Old", ["s1", "s2", "s1"])
                ),
            ],
        });
        const id = client.mutate("playlist.removeMedia", {
            playlistPublicId: "pl1",
            mediaPublicId: "s1",
        });
        expect(entriesOf(client)).toEqual([["s2", "song"]]);
        socket.receive({
            type: "mutation_result",
            mutationId: id,
            ok: false,
            error: "SYNC_PLAYLIST_FORBIDDEN",
        });
        expect(entriesOf(client)).toEqual([
            ["s1", "song"],
            ["s2", "song"],
            ["s1", "song"],
        ]);
    });
});

describe("SyncClient bookmark mutations", () => {
    beforeEach(() => {
        ids = 0;
    });

    const bookmarksOf = (client: SyncClient, media = "s1") =>
        client.read((reader) => selectMediaBookmarks(reader, media));

    it("adds, edits and removes a bookmark at once, in time order", async () => {
        const { client, socket } = await setup();
        bootstrap(socket);
        const late = bookmarkCommands.add(client, {
            mediaPublicId: "s1",
            timestamp: 90,
            description: "Outro",
        });
        const early = bookmarkCommands.add(client, {
            mediaPublicId: "s1",
            timestamp: 10,
            mode: "AUTOSKIP",
        });
        bookmarkCommands.add(client, { mediaPublicId: "s2", timestamp: 5 });
        expect(late).toMatch(/^[A-Za-z0-9]{32}$/);
        expect(
            bookmarksOf(client).map((b) => [b.timestamp, b.mode, b.description])
        ).toEqual([
            [10, "AUTOSKIP", null],
            [90, "NOTHING", "Outro"],
        ]);
        expect(socket.sentOfType("mutate")[0]).toMatchObject({
            name: "bookmark.add",
            args: { publicId: late, mediaPublicId: "s1", timestamp: 90 },
        });

        bookmarkCommands.update(client, late, { timestamp: 5 });
        expect(
            bookmarksOf(client).map((b) => [b.publicId, b.description])
        ).toEqual([
            [late, "Outro"],
            [early, null],
        ]);
        expect(socket.sentOfType("mutate")[3]).toMatchObject({
            name: "bookmark.update",
            args: {
                publicId: late,
                timestamp: 5,
                description: null,
                mode: null,
            },
        });

        bookmarkCommands.remove(client, early);
        expect(bookmarksOf(client).map((b) => b.publicId)).toEqual([late]);
        expect(bookmarksOf(client, "s2")).toHaveLength(1);
    });

    it("drops a bookmark the server refuses", async () => {
        const { client, socket } = await setup();
        bootstrap(socket);
        bookmarkCommands.add(client, { mediaPublicId: "gone", timestamp: 1 });
        expect(bookmarksOf(client, "gone")).toHaveLength(1);
        const [sent] = socket.sentOfType("mutate");
        socket.receive({
            type: "mutation_result",
            mutationId: sent.mutationId,
            ok: false,
            error: "SYNC_MEDIA_NOT_FOUND",
        });
        expect(bookmarksOf(client, "gone")).toEqual([]);
    });
});

describe("library search", () => {
    it("matches every word, ignoring case and accents", () => {
        const row = SyncCollectionRowSchema.parse(playlistRow("Beyoncé Hits"));
        expect(collectionMatchesSearch(row, syncSearchTerms("beyonce"))).toBe(
            true
        );
        expect(collectionMatchesSearch(row, syncSearchTerms("hits ME"))).toBe(
            true
        );
        expect(collectionMatchesSearch(row, syncSearchTerms("hits rock"))).toBe(
            false
        );
        expect(collectionMatchesSearch(row, syncSearchTerms("   "))).toBe(true);
    });
});

describe("storage persistence", () => {
    it("records whether the platform keeps the data", async () => {
        class PersistedStorage extends MemorySyncStorage {
            persist = vi.fn(async () => false);
        }
        const storage = new PersistedStorage();
        const { client } = await setup(storage);
        await Promise.resolve();
        expect(storage.persist).toHaveBeenCalledTimes(1);
        expect(client.status.get().storagePersisted).toBe(false);
    });

    it("treats storage without a persist request as durable", async () => {
        const { client } = await setup();
        expect(client.status.get().storagePersisted).toBe(true);
    });
});

describe("lost storage", () => {
    it("re-bootstraps when storage reports an eviction", async () => {
        class EvictedStorage extends MemorySyncStorage {
            async load() {
                return { ...(await super.load()), evicted: true };
            }
        }
        const { client, socket } = await setup(new EvictedStorage());
        expect(client.status.get()).toMatchObject({
            storageEvicted: true,
            hasData: false,
        });
        expect(socket.sentOfType("hello")[0]).toMatchObject({ cursor: null });
    });

    it("starts empty instead of failing when storage cannot be read", async () => {
        class BrokenStorage extends MemorySyncStorage {
            cleared = 0;
            async load(): Promise<never> {
                throw new Error("Connection to Indexed Database server lost");
            }
            async clear() {
                this.cleared += 1;
                await super.clear();
            }
        }
        const storage = new BrokenStorage();
        const { client, socket } = await setup(storage);
        expect(storage.cleared).toBe(1);
        expect(client.status.get()).toMatchObject({
            phase: "connecting",
            storageEvicted: true,
            hasData: false,
        });
        expect(socket.sentOfType("hello")[0]).toMatchObject({ cursor: null });
    });
});

describe("crash recovery", () => {
    beforeEach(() => {
        ids = 0;
    });

    /**
     * Storage the process dies in front of: once ``alive`` is false, writes
     * never finish and never reach the underlying storage, as after a kill.
     */
    class KillableStorage extends MemorySyncStorage {
        alive = true;
        cursors: (number | null)[] = [];

        async write(change: SyncStorageWrite): Promise<void> {
            if (!this.alive) return new Promise<void>(() => undefined);
            await super.write(change);
            if (change.meta) this.cursors.push(change.meta.cursor);
        }
    }

    function rename(cursor: number, name: string) {
        return {
            type: "changes",
            cursor,
            ops: [op("collections", "pl1", playlistRow(name, ["s1"]))],
        };
    }

    const library = (client: SyncClient) => ({
        name: nameOf(client),
        entries: client.store
            .get<Row>("collections", "pl1")
            ?.entries.map((entry) => entry.publicId),
        rows: client.store.list("library").length,
    });

    it("stores changes in the order it applied them", async () => {
        const storage = new KillableStorage();
        const { client, socket } = await setup(storage);
        bootstrap(socket, 10);
        for (let cursor = 11; cursor <= 15; cursor++)
            socket.receive(rename(cursor, `Name ${cursor}`));
        await client.flush();
        expect(storage.cursors).toEqual([10, 11, 12, 13, 14, 15]);
    });

    it("resumes from the last stored cursor after a kill mid-batch and catches up", async () => {
        const storage = new KillableStorage();
        const first = await setup(storage);
        bootstrap(first.socket, 10);
        first.socket.receive(rename(11, "Stored"));
        await first.client.flush();

        // The process dies: memory moves on, storage keeps only what was flushed.
        storage.alive = false;
        first.socket.receive(rename(12, "Lost"));
        first.socket.receive(rename(13, "Also lost"));
        expect(nameOf(first.client)).toBe("Also lost");
        first.client.stop();
        // Let the dead process's queued writes run (and hang) before the restart.
        await new Promise((resolve) => setTimeout(resolve, 0));

        storage.alive = true;
        const second = await setup(storage);
        expect(nameOf(second.client)).toBe("Stored");
        expect(second.socket.sentOfType("hello")[0]).toMatchObject({
            cursor: 11,
        });

        // The server replays everything after the stored cursor.
        second.socket.receive({
            type: "welcome",
            protocol: 1,
            schemaVersion: 1,
            mode: "catchup",
        });
        second.socket.receive(rename(12, "Lost"));
        second.socket.receive(rename(13, "Also lost"));
        await second.client.flush();

        expect(library(second.client)).toEqual(library(first.client));
        expect(second.client.status.get().cursor).toBe(13);
        expect((await storage.load()).meta?.cursor).toBe(13);
    });
});

describe("sign-out", () => {
    it("wipes memory and storage and runs reset handlers", async () => {
        const storage = new MemorySyncStorage();
        const { client, socket } = await setup(storage);
        bootstrap(socket);
        client.mutate("playlist.rename", {
            publicId: "pl1",
            name: "Pending",
        });
        expect(nameOf(client)).toBe("Pending");
        const handler = vi.fn();
        const removed = vi.fn();
        client.onReset(handler);
        client.onReset(removed)();

        await client.reset();

        expect(nameOf(client)).toBeUndefined();
        expect(client.store.list("library")).toEqual([]);
        expect(client.status.get()).toMatchObject({
            phase: "signed-out",
            hasData: false,
            cursor: null,
            pendingMutations: 0,
        });
        expect(await storage.load()).toEqual({
            meta: null,
            rows: [],
            pending: [],
        });
        expect(handler).toHaveBeenCalledTimes(1);
        expect(removed).not.toHaveBeenCalled();
        expect(socket.readyState).toBe(3);
    });

    it("keeps a wiped account wiped when a write or start was still queued", async () => {
        const storage = new MemorySyncStorage();
        const { client, socket, sockets } = await setup(storage);
        bootstrap(socket);
        // A change arrives and its write is queued, then the user signs out.
        socket.receive({
            type: "changes",
            cursor: 11,
            ops: [op("collections", "pl1", playlistRow("Late"))],
        });
        await client.reset();
        expect((await storage.load()).rows).toEqual([]);

        await client.start();
        expect(sockets).toHaveLength(1);
        expect(client.status.get().phase).toBe("signed-out");
    });

    it("discards a snapshot that finishes loading after sign-out", async () => {
        const storage = new MemorySyncStorage();
        await storage.write({
            puts: [["collections", "pl1", playlistRow("Stored")]],
            deletes: [],
            meta: {
                cursor: 5,
                schemaVersion: ROCKIT_SYNC_SCHEMA_VERSION,
                subscriptions: [],
            },
        });
        const client = new SyncClient({
            url: "ws://test/sync/v1",
            schemaVersion: ROCKIT_SYNC_SCHEMA_VERSION,
            storage,
            tables: ROCKIT_SYNC_TABLES,
            mutations: rockitSyncMutations(VIEWER),
            createSocket: () => new FakeSocket(),
        });
        const starting = client.start();
        const resetting = client.reset();
        await Promise.all([starting, resetting]);
        expect(nameOf(client)).toBeUndefined();
        expect(client.status.get().phase).toBe("signed-out");
    });

    it("tells listeners which tables the server changed, not optimistic ones", async () => {
        const { client, socket } = await setup();
        const seen: Array<string[] | null> = [];
        client.onServerChanges((tables) =>
            seen.push(tables ? [...tables].sort() : null)
        );
        bootstrap(socket);
        client.mutate("playlist.rename", { playlistId: "pl1", name: "New" });
        socket.receive({
            type: "changes",
            cursor: 11,
            ops: [
                op("collections", "pl1", playlistRow("New")),
                op("library", "pl1", null),
            ],
        });
        socket.receive({ type: "changes", cursor: 12, ops: [] });
        expect(seen).toEqual([null, ["collections", "library"]]);
    });
});

describe("SyncClient outbox", () => {
    const listen = defineSyncEvent<{ mediaId: string }>({
        name: "listen.record",
        apply: (tx, args) => tx.put("recent", args.mediaId, { at: 1 }),
    });
    const skip = defineSyncEvent<{ mediaId: string }>({ name: "media.skip" });
    const events = { mutations: [listen, skip] };

    beforeEach(() => {
        ids = 0;
    });

    it("keeps events in the outbox until a flush, applying derived rows at once", async () => {
        const { client, socket } = await setup(undefined, undefined, events);
        bootstrap(socket);
        client.mutate("listen.record", { mediaId: "s1" });
        client.mutate("media.skip", { mediaId: "s2" });
        expect(client.store.get("recent", "s1")).toEqual({ at: 1 });
        expect(socket.sentOfType("mutate")).toEqual([]);

        client.flushOutbox();
        client.flushOutbox();
        expect(socket.sentOfType("mutate")).toEqual([
            {
                type: "mutate",
                mutationId: "m1",
                name: "listen.record",
                args: { mediaId: "s1" },
            },
            {
                type: "mutate",
                mutationId: "m2",
                name: "media.skip",
                args: { mediaId: "s2" },
            },
        ]);
    });

    it("drops the derived row once the server's rows arrive", async () => {
        const { client, socket } = await setup(undefined, undefined, events);
        bootstrap(socket);
        client.mutate("listen.record", { mediaId: "s1" });
        client.flushOutbox();
        socket.receive({
            type: "mutation_result",
            mutationId: "m1",
            ok: true,
            cursor: 11,
        });
        expect(client.store.get("recent", "s1")).toEqual({ at: 1 });
        socket.receive({ type: "changes", cursor: 11, ops: [] });
        expect(client.store.get("recent", "s1")).toBeUndefined();
        expect(client.status.get().pendingMutations).toBe(0);
    });

    it("persists events and sends them, with the same ids, on the next connection", async () => {
        const first = await setup(undefined, undefined, events);
        bootstrap(first.socket);
        first.client.mutate("listen.record", { mediaId: "s1" });
        first.client.flushOutbox();
        first.client.stop();
        await first.client.flush();

        const { socket } = await setup(first.storage, undefined, events);
        socket.receive({
            type: "welcome",
            protocol: 1,
            schemaVersion: 1,
            mode: "catchup",
        });
        expect(socket.sentOfType("mutate")).toEqual([
            expect.objectContaining({
                mutationId: "m1",
                name: "listen.record",
            }),
        ]);
    });

    it("flushes at an interval while connected", async () => {
        vi.useFakeTimers();
        try {
            const { client, socket } = await setup(undefined, undefined, {
                ...events,
                outboxIntervalMs: 1000,
            });
            bootstrap(socket);
            client.mutate("media.skip", { mediaId: "s1" });
            vi.advanceTimersByTime(999);
            expect(socket.sentOfType("mutate")).toHaveLength(0);
            vi.advanceTimersByTime(1);
            expect(socket.sentOfType("mutate")).toHaveLength(1);
            client.stop();
        } finally {
            vi.useRealTimers();
        }
    });

    it("drops a refused event without reporting a rejection", async () => {
        const { client, socket } = await setup(undefined, undefined, events);
        bootstrap(socket);
        client.mutate("listen.record", { mediaId: "s1" });
        client.flushOutbox();
        socket.receive({
            type: "mutation_result",
            mutationId: "m1",
            ok: false,
            error: "SYNC_INVALID_ARGUMENTS",
        });
        expect(client.store.get("recent", "s1")).toBeUndefined();
        expect(client.rejections.get()).toBeNull();
    });

    it("empties the outbox when the account is wiped", async () => {
        const { client, socket, storage } = await setup(
            undefined,
            undefined,
            events
        );
        bootstrap(socket);
        client.mutate("listen.record", { mediaId: "s1" });
        await client.reset();
        expect((await storage.load()).pending).toEqual([]);
        expect(client.store.get("recent", "s1")).toBeUndefined();
    });
});

describe("SyncClient debug log", () => {
    it("logs the storage load, messages in and out, the bootstrap and going live", async () => {
        const events: Array<[string, Record<string, unknown> | undefined]> = [];
        const logger: SyncLogger = {
            log: (event, details) => events.push([event, details]),
        };
        const { client, socket } = await setup(undefined, undefined, {
            logger,
        });
        bootstrap(socket);
        await client.flush();
        const names = events.map(([event]) => event);
        expect(names).toEqual(
            expect.arrayContaining([
                "start",
                "storage loaded",
                "socket open",
                "→ hello",
                "← welcome",
                "← bootstrap_rows",
                "bootstrap complete",
                "live",
                "phase bootstrapping → live",
                "storage write",
            ])
        );
        const complete = events.find(
            ([event]) => event === "bootstrap complete"
        )?.[1];
        expect(complete).toMatchObject({ batches: 2, cursor: 10 });
        expect(complete?.rows).toBeGreaterThan(0);
        expect(events.find(([event]) => event === "live")?.[1]).toMatchObject({
            mode: "bootstrap",
        });
    });

    it("logs nothing without a logger", async () => {
        const log = vi.spyOn(console, "log");
        const { socket } = await setup();
        bootstrap(socket);
        expect(log).not.toHaveBeenCalled();
        log.mockRestore();
    });
});
