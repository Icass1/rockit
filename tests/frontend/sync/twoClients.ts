import { deepStrictEqual } from "node:assert/strict";
import type { SyncCollectionRow, SyncLibraryRow } from "@/dto";
import type { SyncSocket } from "@/models/interfaces/syncEngine";
import { rockitSyncMutations } from "@/lib/sync/domain/mutations/rockitSyncMutations";
import { SYNC_MUTATIONS } from "@/lib/sync/domain/mutations/syncMutationNames";
import {
    ROCKIT_SYNC_SCHEMA_VERSION,
    ROCKIT_SYNC_TABLES,
} from "@/lib/sync/domain/rockitSyncSchema";
import { createSyncPublicId } from "@/lib/sync/domain/syncPublicId";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";
import { MemorySyncStorage } from "@/lib/sync/engine/memorySyncStorage";
import { SyncClient } from "@/lib/sync/engine/syncClient";

/**
 * Real ``SyncClient``s against a running ``/sync/v1``, driven by the backend's
 * ``test_sync_two_clients.py``, which starts the server and passes:
 *
 *   twoClients.ts <scenario> <sync url> <viewer> <friend> <playlist> <song,song>
 *
 * (public ids of the signed-in user, another user, a library playlist and
 * library songs).
 *
 * Both clients belong to the same user, like a desktop and a phone. Exits
 * non-zero, with the reason on stderr, when a check fails.
 */

type Scenario = "live" | "offline" | "optimistic";

const WAIT_MS = 10_000;

interface Setup {
    url: string;
    viewer: { publicId: string; username: string };
    /** Another user, to add as a contributor. */
    friend: string;
    playlist: string;
    songs: string[];
}

function createClient(setup: Setup, storage = new MemorySyncStorage()) {
    return new SyncClient({
        url: setup.url,
        schemaVersion: ROCKIT_SYNC_SCHEMA_VERSION,
        storage,
        tables: ROCKIT_SYNC_TABLES,
        mutations: rockitSyncMutations(setup.viewer),
        createSocket: (url) => new WebSocket(url) as unknown as SyncSocket,
    });
}

/** Every client of the run, so a timeout can say what each one holds. */
const clients = new Map<string, SyncClient>();

function describeClients(): string {
    return [...clients]
        .map(([label, client]) =>
            JSON.stringify({
                client: label,
                ...client.diagnostics(),
                error: client.status.get().error,
                rejection: client.rejections.get(),
            })
        )
        .join("\n");
}

async function waitFor(label: string, done: () => boolean): Promise<void> {
    const deadline = Date.now() + WAIT_MS;
    while (!done()) {
        if (Date.now() > deadline)
            throw new Error(`Timed out: ${label}\n${describeClients()}`);
        await new Promise((resolve) => setTimeout(resolve, 10));
    }
}

async function started(client: SyncClient, label: string): Promise<void> {
    await client.start();
    await waitFor(`${label} is live`, () => {
        const status = client.status.get();
        return status.phase === "live" && status.hasData;
    });
}

const settled = (client: SyncClient) =>
    client.status.get().pendingMutations === 0;

/** What a user sees of a row; fields only the server can know are left out. */
function visible(client: SyncClient, table: string, key: string): unknown {
    if (table === SYNC_TABLES.collections) {
        const row = client.store.get<SyncCollectionRow>(table, key);
        if (!row) return null;
        const summary = row.summary;
        return {
            publicId: row.publicId,
            type: summary.type,
            name: summary.name,
            owner: summary.type === "playlist" ? summary.owner.publicId : null,
            contributors:
                summary.type === "playlist"
                    ? summary.contributors.map((c) => [c.userPublicId, c.role])
                    : [],
            entries: row.entries.map((entry) => [entry.publicId, entry.type]),
        };
    }
    if (table === SYNC_TABLES.likes)
        return client.store.has(table, key) ? { publicId: key } : null;
    const row = client.store.get<SyncLibraryRow>(table, key);
    return row ? { publicId: row.publicId, type: row.type } : null;
}

function same(a: unknown, b: unknown): boolean {
    try {
        deepStrictEqual(a, b);
        return true;
    } catch {
        return false;
    }
}

function playlistName(client: SyncClient, playlist: string): string | null {
    return (
        client.store.get<SyncCollectionRow>(SYNC_TABLES.collections, playlist)
            ?.summary.name ?? null
    );
}

function entriesOf(client: SyncClient, playlist: string): string[] {
    return (
        client.store
            .get<SyncCollectionRow>(SYNC_TABLES.collections, playlist)
            ?.entries.map((entry) => entry.publicId) ?? []
    );
}

/** A mutation on one client reaches the other. */
async function live(setup: Setup, a: SyncClient, b: SyncClient) {
    a.mutate(SYNC_MUTATIONS.playlistRename, {
        publicId: setup.playlist,
        name: "Renamed on A",
    });
    await waitFor(
        "B sees A's rename",
        () => playlistName(b, setup.playlist) === "Renamed on A"
    );
    b.mutate(SYNC_MUTATIONS.playlistAddMedia, {
        playlistPublicId: setup.playlist,
        mediaPublicId: setup.songs[0],
        at: new Date().toISOString(),
    });
    await waitFor("A sees B's added song", () =>
        entriesOf(a, setup.playlist).includes(setup.songs[0])
    );
    a.mutate(SYNC_MUTATIONS.likeAdd, {
        mediaPublicIds: [setup.songs[0]],
        at: new Date().toISOString(),
    });
    await waitFor("B sees A's like", () =>
        b.store.has(SYNC_TABLES.likes, setup.songs[0])
    );
}

/** Changes made while one client is away meet once it reconnects. */
async function offline(setup: Setup, a: SyncClient, b: SyncClient) {
    b.stop();
    a.mutate(SYNC_MUTATIONS.playlistRename, {
        publicId: setup.playlist,
        name: "Renamed while B was away",
    });
    await waitFor("A's rename is confirmed", () => settled(a));
    // B is offline: its change applies locally and waits in its outbox.
    b.mutate(SYNC_MUTATIONS.playlistAddMedia, {
        playlistPublicId: setup.playlist,
        mediaPublicId: setup.songs[1],
        at: new Date().toISOString(),
    });
    if (!entriesOf(b, setup.playlist).includes(setup.songs[1]))
        throw new Error("B's offline change is not visible on B");
    await started(b, "B again");
    await waitFor(
        "B catches up with A and sends its change",
        () =>
            settled(b) &&
            playlistName(b, setup.playlist) === "Renamed while B was away" &&
            entriesOf(b, setup.playlist).includes(setup.songs[1])
    );
    await waitFor("A sees B's offline change", () =>
        entriesOf(a, setup.playlist).includes(setup.songs[1])
    );
    deepStrictEqual(
        visible(a, SYNC_TABLES.collections, setup.playlist),
        visible(b, SYNC_TABLES.collections, setup.playlist)
    );

    // A like made offline reaches the other device once B is back.
    b.stop();
    b.mutate(SYNC_MUTATIONS.likeAdd, {
        mediaPublicIds: [setup.songs[1]],
        at: new Date().toISOString(),
    });
    if (!b.store.has(SYNC_TABLES.likes, setup.songs[1]))
        throw new Error("B's offline like is not visible on B");
    await started(b, "B with an offline like");
    await waitFor("A sees B's offline like", () =>
        a.store.has(SYNC_TABLES.likes, setup.songs[1])
    );

    // A burst made offline is resent at once on reconnect; the server must
    // still apply it in order, since the adds need the playlist the create
    // makes and the reorder needs the adds.
    b.stop();
    const burst = createSyncPublicId();
    const at = new Date().toISOString();
    b.mutate(SYNC_MUTATIONS.playlistCreate, {
        publicId: burst,
        name: "Made offline",
        at,
    });
    for (const song of setup.songs)
        b.mutate(SYNC_MUTATIONS.playlistAddMedia, {
            playlistPublicId: burst,
            mediaPublicId: song,
            at,
        });
    b.mutate(SYNC_MUTATIONS.playlistReorder, {
        playlistPublicId: burst,
        mediaPublicId: setup.songs[1],
        beforeMediaPublicId: setup.songs[0],
    });
    const order = [setup.songs[1], setup.songs[0]];
    await started(b, "B with an offline burst");
    await waitFor("B's burst is confirmed", () => settled(b));
    if (b.rejections.get())
        throw new Error(`The burst was rejected\n${describeClients()}`);
    deepStrictEqual(entriesOf(b, burst), order);
    await waitFor("A sees B's burst in order", () =>
        same(entriesOf(a, burst), order)
    );
}

/**
 * Each mutation's optimistic rows equal the rows the change log delivers,
 * on the client that made it and on the other one.
 */
async function optimistic(setup: Setup, a: SyncClient, b: SyncClient) {
    const created = createSyncPublicId();
    const at = new Date().toISOString();
    const cases: Array<{
        name: string;
        args: Record<string, unknown>;
        rows: Array<[table: string, key: string]>;
    }> = [
        {
            name: SYNC_MUTATIONS.playlistCreate,
            args: { publicId: created, name: "Created on A", at },
            rows: [
                [SYNC_TABLES.collections, created],
                [SYNC_TABLES.library, created],
            ],
        },
        {
            name: SYNC_MUTATIONS.playlistRename,
            args: { publicId: created, name: "  Renamed on A  " },
            rows: [[SYNC_TABLES.collections, created]],
        },
        {
            name: SYNC_MUTATIONS.playlistAddMedia,
            args: {
                playlistPublicId: created,
                mediaPublicId: setup.songs[0],
                at,
            },
            rows: [[SYNC_TABLES.collections, created]],
        },
        {
            name: SYNC_MUTATIONS.playlistRemoveMedia,
            args: {
                playlistPublicId: created,
                mediaPublicId: setup.songs[0],
            },
            rows: [[SYNC_TABLES.collections, created]],
        },
        ...setup.songs.map((song) => ({
            name: SYNC_MUTATIONS.playlistAddMedia,
            args: { playlistPublicId: created, mediaPublicId: song, at },
            rows: [[SYNC_TABLES.collections, created]] as Array<
                [string, string]
            >,
        })),
        {
            name: SYNC_MUTATIONS.playlistReorder,
            args: {
                playlistPublicId: created,
                mediaPublicId: setup.songs[1],
                beforeMediaPublicId: setup.songs[0],
            },
            rows: [[SYNC_TABLES.collections, created]],
        },
        {
            // Showing it again is not optimistic (the row has no disabled
            // entries to restore), so only hiding is compared.
            name: SYNC_MUTATIONS.playlistSetDisabled,
            args: {
                playlistPublicId: created,
                mediaPublicId: setup.songs[0],
                disabled: true,
            },
            rows: [[SYNC_TABLES.collections, created]],
        },
        {
            name: SYNC_MUTATIONS.playlistAddContributor,
            args: {
                playlistPublicId: created,
                userPublicId: setup.friend,
                username: setup.friend,
                role: "EDITOR",
            },
            rows: [[SYNC_TABLES.collections, created]],
        },
        {
            name: SYNC_MUTATIONS.playlistRemoveContributor,
            args: { playlistPublicId: created, userPublicId: setup.friend },
            rows: [[SYNC_TABLES.collections, created]],
        },
        {
            name: SYNC_MUTATIONS.libraryRemove,
            args: { mediaPublicId: setup.songs[1] },
            rows: [[SYNC_TABLES.library, setup.songs[1]]],
        },
        {
            name: SYNC_MUTATIONS.libraryAdd,
            args: { mediaPublicId: setup.songs[1], type: "song", at },
            rows: [[SYNC_TABLES.library, setup.songs[1]]],
        },
        {
            name: SYNC_MUTATIONS.likeAdd,
            args: { mediaPublicIds: setup.songs, at },
            rows: setup.songs.map(
                (song) => [SYNC_TABLES.likes, song] as [string, string]
            ),
        },
        {
            name: SYNC_MUTATIONS.likeRemove,
            args: { mediaPublicIds: [setup.songs[0]] },
            rows: setup.songs.map(
                (song) => [SYNC_TABLES.likes, song] as [string, string]
            ),
        },
        {
            name: SYNC_MUTATIONS.playlistDelete,
            args: { publicId: created },
            rows: [
                [SYNC_TABLES.collections, created],
                [SYNC_TABLES.library, created],
            ],
        },
    ];
    for (const { name, args, rows } of cases) {
        a.mutate(name, args);
        const expected = rows.map(([table, key]) => visible(a, table, key));
        await waitFor(`${name} is confirmed on A`, () => settled(a));
        const delivered = rows.map(([table, key]) => visible(a, table, key));
        try {
            deepStrictEqual(delivered, expected);
        } catch (error) {
            throw new Error(
                `${name}: the log delivered other rows than the optimistic apply\n${String(error)}\n${describeClients()}`
            );
        }
        await waitFor(`B receives ${name}`, () =>
            same(
                rows.map(([table, key]) => visible(b, table, key)),
                expected
            )
        );
    }
}

const SCENARIOS: Record<
    Scenario,
    (setup: Setup, a: SyncClient, b: SyncClient) => Promise<void>
> = { live, offline, optimistic };

async function main(): Promise<void> {
    const [scenario, url, viewer, friend, playlist, songs] =
        process.argv.slice(2);
    if (
        !(scenario in SCENARIOS) ||
        !url ||
        !viewer ||
        !friend ||
        !playlist ||
        !songs
    )
        throw new Error(
            "Usage: twoClients.ts <live|offline|optimistic> <url> <viewer> <friend> <playlist> <songs>"
        );
    const setup: Setup = {
        url,
        viewer: { publicId: viewer, username: viewer },
        friend,
        playlist,
        songs: songs.split(","),
    };
    const a = createClient(setup);
    const b = createClient(setup);
    clients.set("A", a).set("B", b);
    try {
        await Promise.all([started(a, "A"), started(b, "B")]);
        await SCENARIOS[scenario as Scenario](setup, a, b);
        process.stdout.write(`two clients: ${scenario} passed\n`);
    } finally {
        a.stop();
        b.stop();
    }
}

main().then(
    () => process.exit(0),
    (error: unknown) => {
        process.stderr.write(
            `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`
        );
        process.exit(1);
    }
);
