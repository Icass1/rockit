import type { SyncCollectionRow, SyncLibraryRow } from "@/dto";
import type {
    SyncMutation,
    SyncWriteTransaction,
} from "@/models/interfaces/syncEngine";
import type {
    RockitSyncViewer,
    SyncPlaylistAddContributorMutationArgs,
    SyncPlaylistAddMediaMutationArgs,
    SyncPlaylistCreateMutationArgs,
    SyncPlaylistDeleteMutationArgs,
    SyncPlaylistRemoveContributorMutationArgs,
    SyncPlaylistRemoveMediaMutationArgs,
    SyncPlaylistRenameMutationArgs,
    SyncPlaylistReorderMutationArgs,
    SyncPlaylistSetDisabledMutationArgs,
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
            const type =
                syncMediaTypeOf(tx, args.mediaPublicId) ?? args.type ?? null;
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

    const deletePlaylist = defineSyncMutation<SyncPlaylistDeleteMutationArgs>({
        name: SYNC_MUTATIONS.playlistDelete,
        apply: (tx, args) => {
            if (!getPlaylist(tx, args.publicId)) return;
            // The server also takes it out of other playlists; those rows
            // arrive through the log.
            tx.delete(SYNC_TABLES.collections, args.publicId);
            tx.delete(SYNC_TABLES.library, args.publicId);
        },
    });

    const reorder = defineSyncMutation<SyncPlaylistReorderMutationArgs>({
        name: SYNC_MUTATIONS.playlistReorder,
        apply: (tx, args) => {
            if (args.mediaPublicId === args.beforeMediaPublicId) return;
            const row = getPlaylist(tx, args.playlistPublicId);
            if (!row) return;
            const source = row.entries.findIndex(
                (e) => e.publicId === args.mediaPublicId
            );
            if (source < 0) return;
            const entries = row.entries.filter((_, i) => i !== source);
            const target = entries.findIndex(
                (e) => e.publicId === args.beforeMediaPublicId
            );
            entries.splice(
                target < 0 ? entries.length : target,
                0,
                row.entries[source]
            );
            tx.put<SyncCollectionRow>(
                SYNC_TABLES.collections,
                args.playlistPublicId,
                { ...row, entries }
            );
        },
    });

    const setDisabled = defineSyncMutation<SyncPlaylistSetDisabledMutationArgs>(
        {
            name: SYNC_MUTATIONS.playlistSetDisabled,
            apply: (tx, args) => {
                // Disabled entries are not in the row, so showing one again
                // waits for the server's row, which brings the entry back.
                if (!args.disabled) return;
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

    const addContributor =
        defineSyncMutation<SyncPlaylistAddContributorMutationArgs>({
            name: SYNC_MUTATIONS.playlistAddContributor,
            apply: (tx, args) => {
                const row = getPlaylist(tx, args.playlistPublicId);
                if (!row || args.userPublicId === viewer.publicId) return;
                if (row.summary.type !== "playlist") return;
                const contributor = {
                    userPublicId: args.userPublicId,
                    username: args.username,
                    role: args.role,
                };
                const others = row.summary.contributors.filter(
                    (c) => c.userPublicId !== args.userPublicId
                );
                tx.put<SyncCollectionRow>(
                    SYNC_TABLES.collections,
                    args.playlistPublicId,
                    {
                        ...row,
                        summary: {
                            ...row.summary,
                            contributors: [...others, contributor],
                        },
                    }
                );
            },
        });

    const removeContributor =
        defineSyncMutation<SyncPlaylistRemoveContributorMutationArgs>({
            name: SYNC_MUTATIONS.playlistRemoveContributor,
            apply: (tx, args) => {
                const row = getPlaylist(tx, args.playlistPublicId);
                if (!row || args.userPublicId === viewer.publicId) return;
                if (row.summary.type !== "playlist") return;
                tx.put<SyncCollectionRow>(
                    SYNC_TABLES.collections,
                    args.playlistPublicId,
                    {
                        ...row,
                        summary: {
                            ...row.summary,
                            contributors: row.summary.contributors.filter(
                                (c) => c.userPublicId !== args.userPublicId
                            ),
                        },
                    }
                );
            },
        });

    return [
        renamePlaylist,
        createPlaylist,
        addMedia,
        removeMedia,
        deletePlaylist,
        reorder,
        setDisabled,
        addContributor,
        removeContributor,
    ];
}
