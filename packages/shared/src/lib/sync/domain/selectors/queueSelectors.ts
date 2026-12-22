import type { SyncBookmarkRow, SyncCollectionRow, SyncLibraryRow } from "@/dto";
import type { SyncReader } from "@/models/interfaces/syncEngine";
import type { SyncQueueEntry } from "@/models/interfaces/syncQueue";
import { isStation } from "@/models/types/media";
import type { SyncPlayable } from "@/models/types/syncCatalog";
import { selectPlayable } from "@/lib/sync/domain/selectors/catalogSelectors";
import { selectLikedMedia } from "@/lib/sync/domain/selectors/likeSelectors";
import {
    SYNC_INDEXES,
    SYNC_TABLES,
} from "@/lib/sync/domain/tables/syncTableNames";

// Queues are built here, from the device's copy, instead of by the server:
// starting a list never waits for the network. The rules follow the server's
// ``Collection.queue_async`` so either builder gives the same queue.

/** The largest bookmark time the server stores, in seconds (a 32-bit ms value). */
const MAX_BOOKMARK_SECONDS = 2_147_483.647;

type QueuedMedia = Extract<SyncPlayable, { type: "song" | "video" }>;

function isQueuedMedia(media: SyncPlayable | null): media is QueuedMedia {
    return media?.type === "song" || media?.type === "video";
}

/** A bookmark time in whole milliseconds, or null when it cannot mark a section. */
function bookmarkMs(timestamp: number): number | null {
    if (!Number.isFinite(timestamp)) return null;
    if (timestamp < 0 || timestamp > MAX_BOOKMARK_SECONDS) return null;
    return Math.round(timestamp * 1000);
}

/**
 * A media's queue items: the whole media, or one item per section when the
 * user split it with bookmarks in ``NOTHING`` mode. A section runs from its
 * bookmark to the next bookmark of any mode, or to the end.
 */
function sectionsOf(reader: SyncReader, media: QueuedMedia): SyncQueueEntry[] {
    const bookmarks = reader
        .index(SYNC_INDEXES.bookmarksByMedia, media.publicId)
        .map((key) => reader.get<SyncBookmarkRow>(SYNC_TABLES.bookmarks, key))
        .filter((row): row is SyncBookmarkRow => row !== undefined);
    if (!bookmarks.length)
        return [
            { media, startTimeMs: null, endTimeMs: null, bookmarkName: null },
        ];

    // The server labels a section with the oldest bookmark at its time.
    bookmarks.sort((a, b) =>
        a.addedAt < b.addedAt
            ? -1
            : a.addedAt > b.addedAt
              ? 1
              : a.publicId.localeCompare(b.publicId)
    );
    const durationMs = media.duration_ms ?? null;
    const markers = new Set<number>();
    const starts = new Set<number>();
    const names = new Map<number, string>();
    for (const bookmark of bookmarks) {
        const ms = bookmarkMs(bookmark.timestamp);
        if (ms === null) continue;
        if (!names.has(ms)) names.set(ms, bookmark.description ?? "");
        if (durationMs !== null && ms >= durationMs) continue;
        markers.add(ms);
        if (bookmark.mode === "NOTHING") starts.add(ms);
    }
    if (!starts.size)
        return [
            { media, startTimeMs: null, endTimeMs: null, bookmarkName: null },
        ];
    const sorted = [...markers].sort((a, b) => a - b);
    const sections: SyncQueueEntry[] = [];
    sorted.forEach((ms, index) => {
        if (!starts.has(ms)) return;
        sections.push({
            media,
            startTimeMs: ms,
            endTimeMs: sorted[index + 1] ?? null,
            bookmarkName: names.get(ms) ?? null,
        });
    });
    return sections;
}

/**
 * Walk an album or playlist depth-first, as the server does: every song and
 * video id it holds in order, nested lists expanded in place, repeats kept and
 * cycles skipped. Returns false as soon as the device lacks the list or a list
 * inside it. Iterative, so deep nesting has no recursion limit.
 */
function walkCollection(
    reader: SyncReader,
    publicId: string,
    visit: (mediaPublicId: string) => boolean
): boolean {
    const root = reader.get<SyncCollectionRow>(
        SYNC_TABLES.collections,
        publicId
    );
    if (!root) return false;
    type Step =
        | { media: string }
        | { row: SyncCollectionRow; ancestors: ReadonlySet<string> };
    const stack: Step[] = [{ row: root, ancestors: new Set() }];
    while (stack.length) {
        const step = stack.pop()!;
        if ("media" in step) {
            if (!visit(step.media)) return false;
            continue;
        }
        const path = new Set(step.ancestors).add(step.row.publicId);
        const children: Step[] = [];
        for (const entry of step.row.entries) {
            if (entry.type === "song" || entry.type === "video") {
                children.push({ media: entry.publicId });
            } else if (entry.type === "album" || entry.type === "playlist") {
                if (path.has(entry.publicId)) continue;
                const row = reader.get<SyncCollectionRow>(
                    SYNC_TABLES.collections,
                    entry.publicId
                );
                if (!row) return false;
                children.push({ row, ancestors: path });
            }
        }
        for (let index = children.length - 1; index >= 0; index--)
            stack.push(children[index]);
    }
    return true;
}

/**
 * The queue of an album or playlist: every song and video it holds (see
 * ``walkCollection``), split into bookmark sections. ``null`` while the device
 * does not hold the list, a list inside it or one of its media, so the caller
 * can ask the server instead of playing part of it. The media the user picked,
 * ``startPublicId``, plays whole the first time it appears.
 */
export function selectCollectionQueue(
    reader: SyncReader,
    publicId: string,
    startPublicId?: string
): SyncQueueEntry[] | null {
    const ordered: QueuedMedia[] = [];
    const complete = walkCollection(reader, publicId, (mediaPublicId) => {
        const media = selectPlayable(reader, mediaPublicId);
        if (!isQueuedMedia(media)) return false;
        ordered.push(media);
        return true;
    });
    if (!complete) return null;
    const picked = ordered.findIndex(
        (media) => media.publicId === startPublicId
    );
    return ordered.flatMap((media, index) =>
        index === picked ? [wholeMedia(media)] : sectionsOf(reader, media)
    );
}

/** A media as one entry, without bookmark sections, as featured queues are built. */
function wholeMedia(media: QueuedMedia): SyncQueueEntry {
    return { media, startTimeMs: null, endTimeMs: null, bookmarkName: null };
}

/** The liked songs and videos as a queue, most recently liked first. */
export function selectLikedQueue(reader: SyncReader): SyncQueueEntry[] {
    return selectLikedMedia(reader)
        .filter((media): media is QueuedMedia =>
            isQueuedMedia(media as SyncPlayable)
        )
        .map(wholeMedia);
}

/**
 * Media named by public id (a featured list the server computes) as a queue,
 * in that order. ``null`` while one of them is not on the device.
 */
export function selectMediaQueue(
    reader: SyncReader,
    publicIds: readonly string[]
): SyncQueueEntry[] | null {
    const entries: SyncQueueEntry[] = [];
    for (const publicId of publicIds) {
        const media = selectPlayable(reader, publicId);
        if (!media) return null;
        if (isQueuedMedia(media)) entries.push(wholeMedia(media));
    }
    return entries;
}

/** What "play library" can play, and whether the library held anything at all. */
export interface SyncLibraryPlayback {
    media: SyncPlayable[];
    hasItems: boolean;
}

/**
 * Everything in the library that can play now, once each: saved songs and
 * videos, then the contents of saved albums and playlists. Only downloaded
 * media count. A list the device does not fully
 * hold yet is left out rather than waited for.
 */
export function selectLibraryPlayback(reader: SyncReader): SyncLibraryPlayback {
    const tracks = new Map<string, SyncPlayable>();
    const add = (media: SyncPlayable): void => {
        if (
            (isStation(media) || media.downloaded) &&
            !tracks.has(media.publicId)
        )
            tracks.set(media.publicId, media);
    };
    let hasItems = false;
    for (const type of ["song", "video"] as const) {
        for (const key of reader.index(SYNC_INDEXES.libraryByType, type)) {
            if (!reader.get<SyncLibraryRow>(SYNC_TABLES.library, key)) continue;
            hasItems = true;
            const media = selectPlayable(reader, key);
            if (media) add(media);
        }
    }
    // Sections do not matter here and each media counts once, so the walk
    // skips media already seen without rebuilding them.
    const seen = new Set<string>(tracks.keys());
    for (const type of ["album", "playlist"] as const) {
        for (const key of reader.index(SYNC_INDEXES.libraryByType, type)) {
            if (!reader.get<SyncLibraryRow>(SYNC_TABLES.library, key)) continue;
            hasItems = true;
            walkCollection(reader, key, (mediaPublicId) => {
                if (seen.has(mediaPublicId)) return true;
                seen.add(mediaPublicId);
                const media = selectPlayable(reader, mediaPublicId);
                if (media) add(media);
                return true;
            });
        }
    }
    return { media: [...tracks.values()], hasItems };
}
