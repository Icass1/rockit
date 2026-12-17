import type { SyncSocket, SyncStorage } from "@/models/interfaces/syncEngine";
import { rockitSyncMutations } from "@/lib/sync/domain/mutations/rockitSyncMutations";
import {
    ROCKIT_SYNC_SCHEMA_VERSION,
    ROCKIT_SYNC_TABLES,
} from "@/lib/sync/domain/rockitSyncSchema";
import { selectLibraryItems } from "@/lib/sync/domain/selectors/librarySelectors";
import {
    SYNC_INDEXES,
    SYNC_TABLES,
} from "@/lib/sync/domain/tables/syncTableNames";
import { SyncClient } from "@/lib/sync/engine/syncClient";

/** A bootstrap as the server sends it: totals, then batches of row ops. */
export interface SyncBenchInput {
    totals: Record<string, number>;
    batches: Array<Array<{ table: string; key: string; value: unknown }>>;
}

export interface SyncBenchResult {
    rows: number;
    /** From ``welcome`` until the last bootstrap message is applied in memory. */
    bootstrapMs: number;
    /** Until the bootstrap is in durable storage. */
    persistMs: number;
    /**
     * Heap growth in MB across the bootstrap (synced rows, indexes and the
     * storage adapter's own copy), when the runtime can report it.
     */
    heapMb: number | null;
    /** A new client loading the stored copy until it can render. */
    coldStartMs: number;
    /** The sync-lab library screen's selector: list, sort and join the whole library. */
    libraryQueryMs: number;
    /**
     * The apps' library selector (``selectLibraryItems``) over the whole
     * library, songs rebuilt with their album and artists: first run, then a
     * second run that reuses the rebuilt rows.
     */
    librarySelectorMs: number;
    librarySelectorRepeatMs: number;
    /** The user's playlists through ``library.byType``. */
    playlistIndexMs: number;
    /** Whether one media row change re-runs a query reading a different row. */
    unrelatedRerun: boolean;
}

/** Plays the server side of the socket from pre-serialised messages. */
class ScriptedSocket implements SyncSocket {
    readyState = 0;
    onopen: ((event: unknown) => void) | null = null;
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onclose: ((event: { code: number; reason: string }) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    send(): void {}
    close(code = 1000, reason = ""): void {
        this.readyState = 3;
        this.onclose?.({ code, reason });
    }
    open(): void {
        this.readyState = 1;
        this.onopen?.({});
    }
    deliver(data: string): void {
        this.onmessage?.({ data });
    }
}

const VIEWER = { publicId: "bench-user", username: "bench" };

function createClient(
    storage: SyncStorage,
    socket: ScriptedSocket
): SyncClient {
    return new SyncClient({
        url: "ws://bench/sync/v1",
        schemaVersion: ROCKIT_SYNC_SCHEMA_VERSION,
        storage,
        tables: ROCKIT_SYNC_TABLES,
        mutations: rockitSyncMutations(VIEWER),
        createSocket: () => socket,
    });
}

interface LibraryRow {
    publicId: string;
    addedAt: string;
}

function time(work: () => void): number {
    const started = performance.now();
    work();
    return performance.now() - started;
}

/**
 * Bootstraps a real ``SyncClient`` from ``input`` into ``createStorage()``, then
 * measures a cold start and typical reads. ``createStorage`` is called twice and
 * must return storage over the same data both times.
 */
export async function runSyncBench(
    input: SyncBenchInput,
    createStorage: () => SyncStorage,
    heapMb: () => number | null = () => null
): Promise<SyncBenchResult> {
    let sent = 0;
    const messages = [
        {
            type: "welcome",
            protocol: 1,
            schemaVersion: ROCKIT_SYNC_SCHEMA_VERSION,
            mode: "bootstrap",
        },
        { type: "bootstrap_begin", totals: input.totals },
        ...input.batches.map((ops) => {
            sent += ops.length;
            return { type: "bootstrap_rows", sent, ops };
        }),
        { type: "bootstrap_end", cursor: 1 },
    ].map((message) => JSON.stringify(message));

    const socket = new ScriptedSocket();
    const client = createClient(createStorage(), socket);
    await client.start();
    socket.open();

    const heapBefore = heapMb();
    const started = performance.now();
    for (const message of messages) socket.deliver(message);
    const bootstrapMs = performance.now() - started;
    await client.flush();
    const persistMs = performance.now() - started;
    const heapAfter = heapMb();
    const heap =
        heapBefore === null || heapAfter === null
            ? null
            : heapAfter - heapBefore;

    const store = client.store;
    const libraryQueryMs = time(() => {
        const library = [...store.list<LibraryRow>(SYNC_TABLES.library)].sort(
            (a, b) => b.addedAt.localeCompare(a.addedAt)
        );
        for (const item of library) {
            if (!store.get(SYNC_TABLES.collections, item.publicId))
                store.get(SYNC_TABLES.media, item.publicId);
        }
    });
    const librarySelectorMs = time(() => selectLibraryItems(store));
    const librarySelectorRepeatMs = time(() => selectLibraryItems(store));
    const playlistIndexMs = time(() => {
        for (const key of store.index(SYNC_INDEXES.libraryByType, "playlist"))
            store.get(SYNC_TABLES.collections, key);
    });

    const media = store.list<{ publicId: string }>(SYNC_TABLES.media);
    let reruns = 0;
    const watched = client.query((reader) => {
        reruns += 1;
        return reader.get(SYNC_TABLES.media, media[0].publicId);
    });
    const unsubscribe = watched.subscribe(() => undefined);
    reruns = 0;
    // Change a different row: the query must not re-run.
    const other = store.get<Record<string, unknown>>(
        SYNC_TABLES.media,
        media[1].publicId
    )!;
    store.applyConfirmed([
        {
            table: SYNC_TABLES.media,
            key: media[1].publicId,
            value: { ...other, benchChanged: true },
        },
    ]);
    unsubscribe();
    client.stop();

    const coldSocket = new ScriptedSocket();
    const cold = createClient(createStorage(), coldSocket);
    const coldStarted = performance.now();
    await cold.start();
    const coldStartMs = performance.now() - coldStarted;
    cold.stop();

    return {
        rows: sent,
        bootstrapMs,
        persistMs,
        heapMb: heap,
        coldStartMs,
        libraryQueryMs,
        librarySelectorMs,
        librarySelectorRepeatMs,
        playlistIndexMs,
        unrelatedRerun: reruns > 0,
    };
}

/** Parse the backend test's JSON-lines dump (totals, then one batch per line). */
export function parseSyncBenchDump(text: string): SyncBenchInput {
    const lines = text.split("\n").filter((line) => line.trim().length > 0);
    const header = JSON.parse(lines[0]) as { totals: Record<string, number> };
    return {
        totals: header.totals,
        batches: lines.slice(1).map((line) => JSON.parse(line)),
    };
}
