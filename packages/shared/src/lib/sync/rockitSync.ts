import {
    SyncCollectionRowSchema,
    SyncLibraryRowSchema,
    SyncMediaRowSchema,
    type MediaTypeName,
    type SyncCollectionRow,
    type SyncLibraryRow,
    type SyncMediaRow,
    type SyncPlaylistRenameArgs,
} from "@/dto";
import {
    defineSyncMutation,
    defineSyncTable,
    type SyncRowRef,
} from "@/lib/sync/syncTypes";

/** Must match ``SCHEMA_VERSION`` in the backend's sync connection. */
export const ROCKIT_SYNC_SCHEMA_VERSION = 1;

export const SYNC_TABLES = {
    library: "library",
    collections: "collections",
    media: "media",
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
});

const collectionsTable = defineSyncTable<SyncCollectionRow>({
    name: SYNC_TABLES.collections,
    schema: SyncCollectionRowSchema,
    references: (row) =>
        row.entries.flatMap((entry) => ref(entry.type, entry.publicId)),
});

const mediaTable = defineSyncTable<SyncMediaRow>({
    name: SYNC_TABLES.media,
    schema: SyncMediaRowSchema,
});

export const ROCKIT_SYNC_TABLES = [libraryTable, collectionsTable, mediaTable];

const renamePlaylist = defineSyncMutation<SyncPlaylistRenameArgs>({
    name: "playlist.rename",
    apply: (tx, args) => {
        const row = tx.get<SyncCollectionRow>(
            SYNC_TABLES.collections,
            args.publicId
        );
        if (!row || row.summary.type !== "playlist") return;
        tx.put<SyncCollectionRow>(SYNC_TABLES.collections, args.publicId, {
            ...row,
            summary: { ...row.summary, name: args.name.trim() },
        });
    },
});

export const ROCKIT_SYNC_MUTATIONS = [renamePlaylist];
