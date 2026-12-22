import type { QueueResponseItem } from "@/dto";
import { isFeaturedCollectionId } from "@/http/collectionHttp";
import { getRockIt } from "@/rockit/rockitRef";
import { shuffle } from "@/utils/arrayTools";
import { downloadCollectionOffline } from "@/utils/downloadCollectionOffline";
import type { RemoteQueryDefinition } from "@/models/interfaces/remoteQuery";
import type { SyncQueueEntry } from "@/models/interfaces/syncQueue";
import {
    isQueueable,
    isSong,
    isStation,
    type TPlayableMedia,
    type TQueueMedia,
} from "@/models/types/media";
import type { QueueRequest, ResolvedQueue } from "@/models/types/queueRequest";
import { LIKED_PLAYLIST_ID } from "@/lib/sync/domain/likedPlaylist";
import {
    featuredSongIdsQuery,
    type FeaturedSongIdsParams,
} from "@/lib/sync/domain/queries/featuredSongIdsQuery";
import {
    selectCollectionQueue,
    selectLibraryPlayback,
    selectLikedQueue,
    selectMediaQueue,
} from "@/lib/sync/domain/selectors/queueSelectors";
import { getActiveSync } from "@/lib/sync/engine/activeSync";

// The one place, shared by every frontend, that decides what a queue holds.
// Lists are read from the device's synced copy whenever it holds them, so a
// queue starts in the same frame; the server only builds queues the device
// cannot (a list it does not hold, or a client that is not signed in).

const NONE: ResolvedQueue = { kind: "none" };

let featuredSongIds:
    RemoteQueryDefinition<FeaturedSongIdsParams, string[]> | undefined;

/** A media without bookmark sections, as one queue entry. */
export function wholeEntry(media: TQueueMedia): SyncQueueEntry {
    return { media, startTimeMs: null, endTimeMs: null, bookmarkName: null };
}

function entriesOf(items: readonly QueueResponseItem[]): SyncQueueEntry[] {
    return items.map((item) => ({
        media: item.media,
        startTimeMs: item.startTimeMs ?? null,
        endTimeMs: item.endTimeMs ?? null,
        bookmarkName: item.bookmarkName ?? null,
    }));
}

/**
 * The queue of a list built from the device's copy, or ``null`` when the
 * device cannot build it: no complete copy, a list or media not synced, or a
 * featured list the server computes whose songs are not cached. Albums,
 * playlists and the liked songs are synced; other featured lists use their
 * cached song ids. ``startPublicId`` is the media the user picked, which an
 * album or playlist queues whole instead of in bookmark sections.
 */
export function listQueueFromDevice(
    publicId: string,
    startPublicId?: string
): SyncQueueEntry[] | null {
    const sync = getActiveSync();
    if (!sync?.client.status.get().hasData) return null;
    if (publicId === LIKED_PLAYLIST_ID)
        return sync.client.read(selectLikedQueue);
    if (isFeaturedCollectionId(publicId)) {
        featuredSongIds ??= featuredSongIdsQuery(getRockIt().http);
        const ids = sync.remote.query(featuredSongIds, publicId).get().data;
        return ids
            ? sync.client.read((reader) => selectMediaQueue(reader, ids))
            : null;
    }
    return sync.client.read((reader) =>
        selectCollectionQueue(reader, publicId, startPublicId)
    );
}

/**
 * A list's entries for adding to the queue or reading its media: from the
 * device when it holds the list, else from the server without saving a queue.
 */
export async function listEntriesAsync(
    publicId: string
): Promise<SyncQueueEntry[] | null> {
    const local = listQueueFromDevice(publicId);
    if (local) return local;
    const response = await getRockIt().http.resolveCollectionQueue(publicId);
    if (!response.isOk()) {
        getRockIt().notificationManager.notifyError(response.message);
        return null;
    }
    return entriesOf(response.result.queue);
}

function entries(
    list: SyncQueueEntry[],
    listPublicId: string | null,
    startPublicId?: string
): ResolvedQueue {
    if (!list.length) {
        const { notificationManager, vocabularyManager } = getRockIt();
        notificationManager.notifyWarn(vocabularyManager.vocabulary.NO_SONGS);
        return NONE;
    }
    return {
        kind: "entries",
        entries: list,
        listPublicId,
        startPublicId,
        persist: true,
        autoplay: true,
        recordClick: false,
    };
}

/** Offline: the list's media saved on the device, from the copy or the saved pages. */
async function resolveOfflineList(
    publicId: string,
    startPublicId: string | undefined,
    preview: TPlayableMedia | undefined,
    isCurrent: () => boolean
): Promise<ResolvedQueue> {
    const { http, notificationManager, queuePlatform, vocabularyManager } =
        getRockIt();
    let list = listQueueFromDevice(publicId, startPublicId);
    if (!list) {
        // A list the device does not hold: walk the pages saved with its download.
        const songs: TPlayableMedia[] = [];
        try {
            await downloadCollectionOffline(http, publicId, {
                isCurrent,
                save: async (song) => {
                    songs.push(song);
                },
            });
        } catch {
            if (
                preview &&
                !songs.some((song) => song.publicId === preview.publicId)
            )
                songs.push(preview);
        }
        list = songs.filter(isQueueable).map(wholeEntry);
    }
    const saved = await Promise.all(
        list.map((entry) =>
            isSong(entry.media) && queuePlatform
                ? queuePlatform.isSavedOffline(entry.media.publicId)
                : Promise.resolve(false)
        )
    );
    if (!isCurrent()) return NONE;
    const playable = list.filter((_, index) => saved[index]);
    if (
        !playable.length ||
        (startPublicId &&
            !playable.some((entry) => entry.media.publicId === startPublicId))
    ) {
        notificationManager.notifyError(
            vocabularyManager.vocabulary.NO_OFFLINE_MEDIA
        );
        return NONE;
    }
    return entries(playable, publicId, startPublicId);
}

async function resolveList(
    request: Extract<QueueRequest, { source: "list" }>,
    isCurrent: () => boolean
): Promise<ResolvedQueue> {
    const { publicId, startPublicId } = request;
    const { http, notificationManager, queuePlatform, userManager } =
        getRockIt();
    if (queuePlatform?.isOffline())
        return resolveOfflineList(
            publicId,
            startPublicId,
            request.preview,
            isCurrent
        );
    const local = listQueueFromDevice(publicId, startPublicId);
    if (
        local &&
        (!startPublicId ||
            local.some((entry) => entry.media.publicId === startPublicId))
    )
        return entries(local, publicId, startPublicId);

    // Without an account nothing is saved: the server only resolves the list.
    if (!userManager.loggedInAtom.get()) {
        const response = await http.resolveCollectionQueue(publicId);
        if (!isCurrent()) return NONE;
        if (!response.isOk()) {
            notificationManager.notifyError(response.message);
            return NONE;
        }
        return entries(
            entriesOf(response.result.queue),
            publicId,
            startPublicId
        );
    }

    // A list the device does not hold: the server builds and saves the queue.
    const payload = { startPublicId: startPublicId ?? null };
    const response = isFeaturedCollectionId(publicId)
        ? await http.createFeaturedQueue(publicId, payload)
        : await http.createCollectionQueue(publicId, payload);
    if (!isCurrent()) return NONE;
    if (response.isOk()) return { kind: "server", queue: response.result };
    if (response.code === 0) {
        // No connection: a list the platform cached still plays.
        const cached = await http.resolveCollectionQueue(publicId);
        if (!isCurrent()) return NONE;
        if (cached.isOk())
            return entries(
                entriesOf(cached.result.queue),
                publicId,
                startPublicId
            );
    }
    notificationManager.notifyError(response.message);
    return NONE;
}

async function resolveLists(
    request: Extract<QueueRequest, { source: "lists" }>,
    isCurrent: () => boolean
): Promise<ResolvedQueue> {
    const { http, notificationManager, vocabularyManager } = getRockIt();
    const parts = request.publicIds.map((publicId) =>
        listQueueFromDevice(publicId)
    );
    const missing = request.publicIds.filter((_, index) => !parts[index]);
    let failed = false;
    const resolved = new Map<string, SyncQueueEntry[]>();
    for (let offset = 0; offset < missing.length; offset += 4) {
        const results = await Promise.allSettled(
            missing
                .slice(offset, offset + 4)
                .map((publicId) => http.resolveCollectionQueue(publicId))
        );
        if (!isCurrent()) return NONE;
        results.forEach((result, index) => {
            if (result.status === "fulfilled" && result.value.isOk())
                resolved.set(
                    missing[offset + index],
                    entriesOf(result.value.result.queue)
                );
            else failed = true;
        });
    }
    if (failed)
        notificationManager.notifyWarn(
            vocabularyManager.vocabulary.ERROR_GETTING_QUEUE
        );
    const list = request.publicIds.flatMap(
        (publicId, index) => parts[index] ?? resolved.get(publicId) ?? []
    );
    if (!list.length) return NONE;
    return entries(list, request.listPublicId, list[0].media.publicId);
}

/** Library media that can play now, from the device or, without a copy, the server. */
async function libraryMediaAsync(
    isCurrent: () => boolean
): Promise<{ media: TPlayableMedia[]; hasItems: boolean } | null> {
    const sync = getActiveSync();
    if (sync?.client.status.get().hasData)
        return sync.client.read(selectLibraryPlayback);
    const { http, notificationManager, vocabularyManager } = getRockIt();
    const response = await http.getUserLibraryMedias();
    if (!isCurrent()) return null;
    if (!response.isOk()) {
        notificationManager.notifyError(response.message);
        return null;
    }
    const { songs, videos, albums, playlists } = response.result;
    const tracks = new Map<string, TPlayableMedia>();
    const add = (item: TPlayableMedia): void => {
        if ((isStation(item) || item.downloaded) && !tracks.has(item.publicId))
            tracks.set(item.publicId, item);
    };
    for (const { item } of [...songs, ...videos]) add(item);
    const collections = [
        ...new Set([...albums, ...playlists].map(({ item }) => item.publicId)),
    ];
    let failed = false;
    for (let offset = 0; offset < collections.length; offset += 4) {
        const results = await Promise.allSettled(
            collections
                .slice(offset, offset + 4)
                .map((id) => http.resolveCollectionQueue(id))
        );
        if (!isCurrent()) return null;
        for (const result of results) {
            if (result.status === "fulfilled" && result.value.isOk())
                for (const { media } of result.value.result.queue) add(media);
            else failed = true;
        }
    }
    if (failed)
        notificationManager.notifyWarn(
            vocabularyManager.vocabulary.ERROR_GETTING_QUEUE
        );
    return {
        media: [...tracks.values()],
        hasItems: !!(songs.length || videos.length || collections.length),
    };
}

async function resolveLibrary(
    isCurrent: () => boolean
): Promise<ResolvedQueue> {
    const library = await libraryMediaAsync(isCurrent);
    if (!library || !isCurrent()) return NONE;
    if (!library.media.length) {
        const { notificationManager, vocabularyManager } = getRockIt();
        notificationManager.notifyWarn(
            library.hasItems
                ? vocabularyManager.vocabulary.MEDIA_NOT_DOWNLOADED
                : vocabularyManager.vocabulary.NO_SONGS
        );
        return NONE;
    }
    // A shuffled selection starts at the same head in either queue mode.
    const list = shuffle(library.media.filter(isQueueable)).map(wholeEntry);
    const resolved = entries(list, "library", list[0]?.media.publicId);
    return resolved.kind === "entries"
        ? { ...resolved, shuffled: true }
        : resolved;
}

function resolveMedia(
    request: Extract<QueueRequest, { source: "media" }>
): ResolvedQueue {
    const list = request.media.filter(isQueueable).map(wholeEntry);
    if (!list.length) return NONE;
    const start =
        request.startPublicId &&
        list.some((entry) => entry.media.publicId === request.startPublicId)
            ? request.startPublicId
            : undefined;
    return {
        kind: "entries",
        entries: list,
        listPublicId: request.listPublicId ?? null,
        startPublicId: start,
        persist: request.persist ?? true,
        autoplay: request.autoplay ?? true,
        recordClick: start !== undefined,
    };
}

/** Turn a request into a queue. Resolves in the same frame for synced lists. */
export async function resolveQueueRequest(
    request: QueueRequest,
    isCurrent: () => boolean
): Promise<ResolvedQueue> {
    switch (request.source) {
        case "list":
            return resolveList(request, isCurrent);
        case "lists":
            return resolveLists(request, isCurrent);
        case "library":
            return resolveLibrary(isCurrent);
        case "media":
            return resolveMedia(request);
    }
}
