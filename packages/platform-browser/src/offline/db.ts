import type {
    BaseSongWithAlbumResponse,
    BaseSongWithoutAlbumResponse,
    HomeStatsResponse,
    NavigationPinResponse,
    OfflineCollectionReference,
    QueueResponse,
    SessionResponse,
    VocabularyResponse,
} from "@rockit/shared";
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import { atom } from "nanostores";

export interface OfflineSongRecord {
    publicId: string;
    name?: string;
    media?: BaseSongWithAlbumResponse | BaseSongWithoutAlbumResponse;
    audioBlob: Blob;
    coverBlob: Blob | null;
    downloadedAt: number;
    sizeBytes: number;
    /**
     * publicIds of library albums that contain this song. Settled when the
     * song is saved offline. Optional so records written before this field
     * existed migrate gracefully (treated as "no known album").
     */
    parentAlbumIds?: string[];
    /**
     * publicIds of playlists that contain this song. Populated from the
     * immediate context (`listPublicId`) at save time and kept in sync when
     * the song is added to / removed from playlists. Not exhaustive.
     */
    parentPlaylistIds?: string[];
    savedCollections?: OfflineCollectionReference[];
}

/** What one account's app frame showed last, besides its session. */
export interface OfflineShellState {
    queue?: QueueResponse;
    pins: NavigationPinResponse[];
}

interface RockItOfflineDB extends DBSchema {
    songs: {
        key: string;
        value: OfflineSongRecord;
    };
    session: {
        key: string;
        value: { data: SessionResponse; savedAt: number };
    };
    vocabulary: {
        key: string;
        value: { data: VocabularyResponse; savedAt: number };
    };
    home: {
        key: string;
        value: { data: HomeStatsResponse; savedAt: number };
    };
    /** Held library snapshots once; reused so the version need not change. */
    library: {
        key: string;
        value: { data: OfflineShellState; savedAt: number };
    };
}

const DB_NAME = "rockit-offline-media";
const DB_VERSION = 4;
let dbPromise: Promise<IDBPDatabase<RockItOfflineDB>> | null = null;

function getDB(): Promise<IDBPDatabase<RockItOfflineDB>> {
    if (!dbPromise) {
        dbPromise = openDB<RockItOfflineDB>(DB_NAME, DB_VERSION, {
            upgrade(db) {
                if (!db.objectStoreNames.contains("songs")) {
                    db.createObjectStore("songs", { keyPath: "publicId" });
                }
                if (!db.objectStoreNames.contains("session")) {
                    db.createObjectStore("session");
                }
                if (!db.objectStoreNames.contains("vocabulary")) {
                    db.createObjectStore("vocabulary");
                }
                if (!db.objectStoreNames.contains("home")) {
                    db.createObjectStore("home");
                }
                if (!db.objectStoreNames.contains("library")) {
                    db.createObjectStore("library");
                }
            },
            // The service worker keeps a connection too; without this, one
            // left open would block a later version from upgrading.
            blocking(_current, _blocked, event) {
                (event.target as IDBDatabase).close();
                dbPromise = null;
            },
        });
    }
    return dbPromise;
}

let resolveArtworkUrl = (url: string): string => url;

/** Host-specific image optimization stays in the host adapter, outside storage. */
export function configureOfflineArtwork(
    resolver: (url: string) => string
): void {
    resolveArtworkUrl = resolver;
}

export async function saveSongOffline(
    publicId: string,
    audioUrl: string,
    coverUrl: string | null,
    parentAlbumIds: string[] = [],
    parentPlaylistIds: string[] = [],
    name?: string
): Promise<void> {
    const audioRes = await fetch(audioUrl);
    if (!audioRes.ok)
        throw new Error(`Offline audio download failed for ${publicId}`);
    const audioBlob = await audioRes.blob();

    const coverBlob: Blob | null = null;
    const savedAt = Date.now();
    const db = await getDB();
    try {
        // Merge with the existing record (if any) so that parent references
        // accumulated via addSongPlaylistRef() / updateOfflineSongPlaylist()
        // survive a re-download of an already-offline song. Without this, a
        // re-save would silently drop every playlist relationship collected
        // over time.
        const existing = await db.get("songs", publicId);
        const mergedAlbumIds = Array.from(
            new Set([...(existing?.parentAlbumIds ?? []), ...parentAlbumIds])
        );
        const mergedPlaylistIds = Array.from(
            new Set([
                ...(existing?.parentPlaylistIds ?? []),
                ...parentPlaylistIds,
            ])
        );

        await db.put("songs", {
            publicId,
            name: name ?? existing?.name,
            media: existing?.media,
            savedCollections: existing?.savedCollections ?? [],
            audioBlob,
            coverBlob: coverBlob ?? existing?.coverBlob ?? null,
            downloadedAt: savedAt,
            sizeBytes:
                audioBlob.size +
                ((coverBlob ?? existing?.coverBlob)?.size ?? 0),
            parentAlbumIds: mergedAlbumIds,
            parentPlaylistIds: mergedPlaylistIds,
        });
        notifyOfflineLibraryChange();
        if (coverUrl) {
            // Artwork must never hold an already-downloaded audio file hostage.
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 10000);
            void (async () => {
                try {
                    const response = await fetch(resolveArtworkUrl(coverUrl), {
                        signal: controller.signal,
                    });
                    if (!response.ok) return;
                    const image = await response.blob();
                    const tx = db.transaction("songs", "readwrite");
                    const current = await tx.store.get(publicId);
                    if (current?.downloadedAt === savedAt)
                        await tx.store.put({
                            ...current,
                            coverBlob: image,
                            sizeBytes: current.audioBlob.size + image.size,
                        });
                    await tx.done;
                    notifyOfflineLibraryChange();
                } catch {
                    /* Optional artwork may be unavailable or the account database closed. */
                } finally {
                    clearTimeout(timer);
                }
            })();
        }
    } catch (err) {
        if (err instanceof DOMException && err.name === "QuotaExceededError") {
            throw new Error("STORAGE_FULL");
        }
        throw err;
    }
}

export async function hasOfflineSong(publicId: string): Promise<boolean> {
    return (await (await getDB()).count("songs", publicId)) > 0;
}

export async function getOfflineSong(
    publicId: string
): Promise<OfflineSongRecord | undefined> {
    const db = await getDB();
    return db.get("songs", publicId);
}

export async function saveOfflineSongCover(
    publicId: string,
    cover: Blob
): Promise<void> {
    const db = await getDB();
    const transaction = db.transaction("songs", "readwrite");
    const song = await transaction.store.get(publicId);
    if (song)
        await transaction.store.put({
            ...song,
            coverBlob: cover,
            sizeBytes: song.audioBlob.size + cover.size,
        });
    await transaction.done;
}

export async function saveOfflineSongMetadata(
    media: BaseSongWithAlbumResponse | BaseSongWithoutAlbumResponse,
    collections: OfflineCollectionReference[] = []
): Promise<void> {
    const db = await getDB();
    const tx = db.transaction("songs", "readwrite");
    const record = await tx.store.get(media.publicId);
    if (record) {
        const memberships = new Map(
            (record.savedCollections ?? []).map((item) => [item.publicId, item])
        );
        for (const collection of collections)
            memberships.set(collection.publicId, collection);
        await tx.store.put({
            ...record,
            media,
            savedCollections: [...memberships.values()],
            parentAlbumIds: [
                ...new Set([
                    ...(record.parentAlbumIds ?? []),
                    ...("album" in media ? [media.album.publicId] : []),
                    ...collections
                        .filter((item) => item.type === "album")
                        .map((item) => item.publicId),
                ]),
            ],
            parentPlaylistIds: [
                ...new Set([
                    ...(record.parentPlaylistIds ?? []),
                    ...collections
                        .filter((item) => item.type === "playlist")
                        .map((item) => item.publicId),
                ]),
            ],
        });
    }
    await tx.done;
    notifyOfflineLibraryChange();
}

export async function listOfflineSongRecords(): Promise<OfflineSongRecord[]> {
    const db = await getDB();
    return db.getAll("songs");
}

/**
 * In-sync helper used when a song is added to / removed from a playlist while
 * already saved offline. Reads the existing record (blobs included) and
 * updates only the parent-playlist references, so the relationship stays
 * accurate without a full re-download. No-op if the song isn't offline.
 */
export async function updateOfflineSongPlaylist(
    publicId: string,
    playlistPublicId: string,
    add: boolean
): Promise<void> {
    const db = await getDB();
    const record = await db.get("songs", publicId);
    if (!record) return;

    const current = record.parentPlaylistIds ?? [];
    const next = add
        ? current.includes(playlistPublicId)
            ? current
            : [...current, playlistPublicId]
        : current.filter((id) => id !== playlistPublicId);

    await db.put("songs", {
        ...record,
        parentPlaylistIds: next,
        savedCollections: record.savedCollections?.filter(
            (item) =>
                add ||
                item.type !== "playlist" ||
                item.publicId !== playlistPublicId
        ),
    });
    notifyOfflineLibraryChange();
}

/**
 * Remove parent references (album and/or playlist ids) from an offline song's
 * record without touching the blobs, so media can be dropped from an album /
 * playlist grouping while staying available if still referenced elsewhere.
 * Returns true when the song is left with NO parent references at all, which
 * signals it can be fully removed from the device. No-op if not offline.
 */
export async function pruneOfflineSongParents(
    publicId: string,
    removeAlbumIds: string[],
    removePlaylistIds: string[]
): Promise<boolean> {
    const db = await getDB();
    const record = await db.get("songs", publicId);
    if (!record) return false;

    const albumIds = (record.parentAlbumIds ?? []).filter(
        (id) => !removeAlbumIds.includes(id)
    );
    const playlistIds = (record.parentPlaylistIds ?? []).filter(
        (id) => !removePlaylistIds.includes(id)
    );

    await db.put("songs", {
        ...record,
        parentAlbumIds: albumIds,
        parentPlaylistIds: playlistIds,
        savedCollections: record.savedCollections?.filter((item) =>
            item.type === "album"
                ? !removeAlbumIds.includes(item.publicId)
                : !removePlaylistIds.includes(item.publicId)
        ),
    });
    notifyOfflineLibraryChange();

    return albumIds.length === 0 && playlistIds.length === 0;
}

export async function deleteOfflineSong(publicId: string): Promise<void> {
    const db = await getDB();
    await db.delete("songs", publicId);
    notifyOfflineLibraryChange();
}

export async function listOfflineSongIds(): Promise<string[]> {
    const db = await getDB();
    return db.getAllKeys("songs");
}

export async function getOfflineStorageBytes(): Promise<number> {
    const db = await getDB();
    const all = await db.getAll("songs");
    return all.reduce((sum, s) => sum + s.sizeBytes, 0);
}

const OFFLINE_CACHE_KEY = "current";

export async function saveSessionOffline(
    session: SessionResponse
): Promise<void> {
    const db = await getDB();
    await db.put(
        "session",
        { data: session, savedAt: Date.now() },
        OFFLINE_CACHE_KEY
    );
}

export async function loadSessionOffline(): Promise<SessionResponse | null> {
    const db = await getDB();
    const record = await db.get("session", OFFLINE_CACHE_KEY);
    return record?.data ?? null;
}

export async function clearSessionOffline(): Promise<void> {
    const db = await getDB();
    await db.delete("session", OFFLINE_CACHE_KEY);
    // The queue and pins shown at start, whoever they belonged to.
    await db.clear("library");

    // Service worker caches hold user-scoped API data keyed by URL only.
    // Purge them on auth transitions so another account on this device
    // can never be served the previous account's session, lists or
    // private playlists. Audio and images are global content and stay.
    if (typeof caches === "undefined") return;

    await Promise.all(
        [
            "rockit-pages",
            "rockit-vocabulary",
            "rockit-session",
            "rockit-lists",
            "rockit-details",
            "rockit-collections",
        ].map((cacheName) => caches.delete(cacheName))
    );
}

export async function saveShellOffline(
    username: string,
    state: OfflineShellState
): Promise<void> {
    if (!username) return;
    const db = await getDB();
    await db.put(
        "library",
        { data: state, savedAt: Date.now() },
        `shell:${username}`
    );
}

export async function loadShellOffline(
    username: string
): Promise<OfflineShellState | null> {
    if (!username) return null;
    const db = await getDB();
    return (await db.get("library", `shell:${username}`))?.data ?? null;
}

export async function saveVocabularyOffline(
    vocabulary: VocabularyResponse
): Promise<void> {
    const db = await getDB();
    await db.put(
        "vocabulary",
        { data: vocabulary, savedAt: Date.now() },
        OFFLINE_CACHE_KEY
    );
}

export async function loadVocabularyOffline(): Promise<VocabularyResponse | null> {
    const db = await getDB();
    const record = await db.get("vocabulary", OFFLINE_CACHE_KEY);
    return record?.data ?? null;
}

export async function saveHomeOffline(
    username: string,
    data: HomeStatsResponse
): Promise<void> {
    if (!username) return;
    const db = await getDB();
    await db.put("home", { data, savedAt: Date.now() }, `user:${username}`);
}

export async function loadHomeOffline(
    username: string
): Promise<HomeStatsResponse | null> {
    if (!username) return null;
    const db = await getDB();
    return (await db.get("home", `user:${username}`))?.data ?? null;
}

export const offlineLibraryRevision = atom(0);
function notifyOfflineLibraryChange(): void {
    offlineLibraryRevision.set(offlineLibraryRevision.get() + 1);
}
