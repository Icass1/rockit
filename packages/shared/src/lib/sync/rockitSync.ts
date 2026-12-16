import {
    SyncCollectionRowSchema,
    SyncLibraryRowSchema,
    SyncMediaRowSchema,
    type MediaTypeName,
    type SyncCollectionRow,
    type SyncLibraryRow,
    type SyncMediaRow,
} from "@/dto";
import type {
    RockitSyncViewer,
    SyncPlaylistAddMediaMutationArgs,
    SyncPlaylistCreateMutationArgs,
    SyncPlaylistRemoveMediaMutationArgs,
    SyncPlaylistRenameMutationArgs,
} from "@/models/types/syncMutations";
import {
    defineSyncMutation,
    defineSyncTable,
    syncIndexName,
    type SyncMutation,
    type SyncRowRef,
    type SyncWriteTransaction,
} from "@/lib/sync/engine/syncTypes";

/** Must match ``SCHEMA_VERSION`` in the backend's sync registry. */
export const ROCKIT_SYNC_SCHEMA_VERSION = 1;

export const SYNC_TABLES = {
    library: "library",
    collections: "collections",
    media: "media",
} as const;

/** Secondary indexes of the synced tables, by full name. */
export const SYNC_INDEXES = {
    /** Library items by media type: ``song``, ``album``, ``playlist``… */
    libraryByType: syncIndexName(SYNC_TABLES.library, "byType"),
    /** Albums and playlists that hold a media, by the media's public id. */
    collectionsByEntry: syncIndexName(SYNC_TABLES.collections, "byEntry"),
    /** Songs by their album's public id. */
    mediaByAlbum: syncIndexName(SYNC_TABLES.media, "byAlbum"),
} as const;

/** The table that holds media of a given type. */
export function syncTableOf(type: MediaTypeName): string | null {
    if (type === "album" || type === "playlist") return SYNC_TABLES.collections;
    if (type === "song" || type === "video" || type === "radio")
        return SYNC_TABLES.media;
    return null;
}

function ref(type: MediaTypeName, key: string): SyncRowRef[] {
    const table = syncTableOf(type);
    return table ? [{ table, key }] : [];
}

const libraryTable = defineSyncTable<SyncLibraryRow>({
    name: SYNC_TABLES.library,
    schema: SyncLibraryRowSchema,
    references: (row) => ref(row.type, row.publicId),
    indexes: { byType: (row) => row.type },
});

const collectionsTable = defineSyncTable<SyncCollectionRow>({
    name: SYNC_TABLES.collections,
    schema: SyncCollectionRowSchema,
    references: (row) =>
        row.entries.flatMap((entry) => ref(entry.type, entry.publicId)),
    indexes: {
        // Entries live inside their collection's row, so the row itself lists
        // a collection's entries; this files collections under each entry.
        byEntry: (row) => row.entries.map((entry) => entry.publicId),
    },
});

const mediaTable = defineSyncTable<SyncMediaRow>({
    name: SYNC_TABLES.media,
    schema: SyncMediaRowSchema,
    indexes: {
        byAlbum: (row) =>
            row.media.type === "song" ? row.media.album.publicId : null,
    },
});

export const ROCKIT_SYNC_TABLES = [libraryTable, collectionsTable, mediaTable];

/** Names of the mutations the backend registers. */
export const SYNC_MUTATIONS = {
    playlistRename: "playlist.rename",
    playlistCreate: "playlist.create",
    playlistAddMedia: "playlist.addMedia",
    playlistRemoveMedia: "playlist.removeMedia",
} as const;

/** Must match ``PUBLIC_ID_PATTERN`` in the backend's sync mutations. */
const PUBLIC_ID_LENGTH = 32;
const PUBLIC_ID_ALPHABET =
    "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";

/** A new public id, for rows the client creates before the server knows them. */
export function createSyncPublicId(): string {
    const bytes = new Uint8Array(PUBLIC_ID_LENGTH);
    globalThis.crypto.getRandomValues(bytes);
    return Array.from(
        bytes,
        (byte) => PUBLIC_ID_ALPHABET[byte % PUBLIC_ID_ALPHABET.length]
    ).join("");
}

const EDITOR_ROLES: ReadonlySet<string> = new Set(["OWNER", "EDITOR"]);

/** Whether the viewer may change a playlist's name or entries. */
export function canEditSyncPlaylist(
    row: SyncCollectionRow,
    viewerPublicId: string
): boolean {
    const summary = row.summary;
    if (summary.type !== "playlist") return false;
    if (summary.owner.publicId === viewerPublicId) return true;
    return summary.contributors.some(
        (contributor) =>
            contributor.userPublicId === viewerPublicId &&
            EDITOR_ROLES.has(contributor.role)
    );
}

/** The media type of a synced row, from whichever table holds it. */
function mediaTypeOf(
    tx: Pick<SyncWriteTransaction, "get">,
    publicId: string
): MediaTypeName | null {
    const library = tx.get<SyncLibraryRow>(SYNC_TABLES.library, publicId);
    if (library) return library.type;
    const media = tx.get<SyncMediaRow>(SYNC_TABLES.media, publicId);
    if (media)
        return media.media.type === "station" ? "radio" : media.media.type;
    const collection = tx.get<SyncCollectionRow>(
        SYNC_TABLES.collections,
        publicId
    );
    return collection ? collection.summary.type : null;
}

function getPlaylist(
    tx: SyncWriteTransaction,
    publicId: string
): SyncCollectionRow | null {
    const row = tx.get<SyncCollectionRow>(SYNC_TABLES.collections, publicId);
    return row && row.summary.type === "playlist" ? row : null;
}

/** The mutations the client applies optimistically, built for one signed-in user. */
export function rockitSyncMutations(viewer: RockitSyncViewer): SyncMutation[] {
    const renamePlaylist = defineSyncMutation<SyncPlaylistRenameMutationArgs>({
        name: SYNC_MUTATIONS.playlistRename,
        apply: (tx, args) => {
            const row = getPlaylist(tx, args.publicId);
            if (!row) return;
            tx.put<SyncCollectionRow>(SYNC_TABLES.collections, args.publicId, {
                ...row,
                summary: { ...row.summary, name: args.name.trim() },
            });
        },
    });

    const createPlaylist = defineSyncMutation<SyncPlaylistCreateMutationArgs>({
        name: SYNC_MUTATIONS.playlistCreate,
        apply: (tx, args) => {
            if (tx.get(SYNC_TABLES.collections, args.publicId)) return;
            // The server adds the real image and owner details when it confirms.
            tx.put<SyncCollectionRow>(SYNC_TABLES.collections, args.publicId, {
                publicId: args.publicId,
                summary: {
                    type: "playlist",
                    description: null,
                    provider: "",
                    publicId: args.publicId,
                    url: `/playlist/${args.publicId}`,
                    providerUrl: "",
                    name: args.name.trim(),
                    contributors: [
                        {
                            userPublicId: viewer.publicId,
                            username: viewer.username,
                            role: "OWNER",
                        },
                    ],
                    imageUrl: "",
                    owner: {
                        type: "artist",
                        genre: null,
                        provider: "",
                        publicId: viewer.publicId,
                        url: "",
                        providerUrl: "",
                        name: viewer.username,
                        imageUrl: "",
                        dominantColor: "",
                    },
                    playableCount: 0,
                },
                entries: [],
            });
            tx.put<SyncLibraryRow>(SYNC_TABLES.library, args.publicId, {
                publicId: args.publicId,
                type: "playlist",
                addedAt: args.at,
            });
        },
    });

    const addMedia = defineSyncMutation<SyncPlaylistAddMediaMutationArgs>({
        name: SYNC_MUTATIONS.playlistAddMedia,
        apply: (tx, args) => {
            if (args.mediaPublicId === args.playlistPublicId) return;
            const row = getPlaylist(tx, args.playlistPublicId);
            if (!row) return;
            if (row.entries.some((e) => e.publicId === args.mediaPublicId))
                return;
            const type = mediaTypeOf(tx, args.mediaPublicId);
            if (!type || type === "artist") return;
            tx.put<SyncCollectionRow>(
                SYNC_TABLES.collections,
                args.playlistPublicId,
                {
                    ...row,
                    entries: [
                        ...row.entries,
                        {
                            publicId: args.mediaPublicId,
                            type,
                            addedAt: args.at,
                        },
                    ],
                }
            );
        },
    });

    const removeMedia = defineSyncMutation<SyncPlaylistRemoveMediaMutationArgs>(
        {
            name: SYNC_MUTATIONS.playlistRemoveMedia,
            apply: (tx, args) => {
                const row = getPlaylist(tx, args.playlistPublicId);
                if (!row) return;
                tx.put<SyncCollectionRow>(
                    SYNC_TABLES.collections,
                    args.playlistPublicId,
                    {
                        ...row,
                        entries: row.entries.filter(
                            (e) => e.publicId !== args.mediaPublicId
                        ),
                    }
                );
            },
        }
    );

    return [renamePlaylist, createPlaylist, addMedia, removeMedia];
}
