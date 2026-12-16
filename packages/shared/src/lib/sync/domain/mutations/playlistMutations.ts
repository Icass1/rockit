import type { SyncCollectionRow, SyncLibraryRow } from "@/dto";
import type {
    SyncMutation,
    SyncWriteTransaction,
} from "@/models/interfaces/syncEngine";
import type {
    RockitSyncViewer,
    SyncPlaylistAddMediaMutationArgs,
    SyncPlaylistCreateMutationArgs,
    SyncPlaylistRemoveMediaMutationArgs,
    SyncPlaylistRenameMutationArgs,
} from "@/models/types/syncMutations";
import { SYNC_MUTATIONS } from "@/lib/sync/domain/mutations/syncMutationNames";
import { syncMediaTypeOf } from "@/lib/sync/domain/selectors/mediaSelectors";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";
import { defineSyncMutation } from "@/lib/sync/engine/syncDefinitions";

function getPlaylist(
    tx: SyncWriteTransaction,
    publicId: string
): SyncCollectionRow | null {
    const row = tx.get<SyncCollectionRow>(SYNC_TABLES.collections, publicId);
    return row && row.summary.type === "playlist" ? row : null;
}

/** The playlist mutations the client applies optimistically, for one signed-in user. */
export function playlistMutations(viewer: RockitSyncViewer): SyncMutation[] {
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
            const type = syncMediaTypeOf(tx, args.mediaPublicId);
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
