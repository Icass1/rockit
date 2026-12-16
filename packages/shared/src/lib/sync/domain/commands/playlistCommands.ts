import type {
    SyncPlaylistAddMediaMutationArgs,
    SyncPlaylistCreateMutationArgs,
    SyncPlaylistRemoveMediaMutationArgs,
    SyncPlaylistRenameMutationArgs,
} from "@/models/types/syncMutations";
import { SYNC_MUTATIONS } from "@/lib/sync/domain/mutations/syncMutationNames";
import { createSyncPublicId } from "@/lib/sync/domain/syncPublicId";
import type { SyncClient } from "@/lib/sync/engine/syncClient";

/** The client operations playlist commands need. */
export type SyncMutator = Pick<SyncClient, "mutate">;

/**
 * Playlist writes as the UI calls them. Each one applies at once and is sent
 * to the server, which confirms or rejects it; none waits for the network.
 */
export const playlistCommands = {
    /** Creates a playlist in the library and returns its new public id. */
    create(client: SyncMutator, name: string): string {
        const publicId = createSyncPublicId();
        client.mutate<SyncPlaylistCreateMutationArgs>(
            SYNC_MUTATIONS.playlistCreate,
            { publicId, name, at: new Date().toISOString() }
        );
        return publicId;
    },
    rename(client: SyncMutator, publicId: string, name: string): void {
        client.mutate<SyncPlaylistRenameMutationArgs>(
            SYNC_MUTATIONS.playlistRename,
            { publicId, name }
        );
    },
    addMedia(
        client: SyncMutator,
        playlistPublicId: string,
        mediaPublicId: string
    ): void {
        client.mutate<SyncPlaylistAddMediaMutationArgs>(
            SYNC_MUTATIONS.playlistAddMedia,
            { playlistPublicId, mediaPublicId, at: new Date().toISOString() }
        );
    },
    removeMedia(
        client: SyncMutator,
        playlistPublicId: string,
        mediaPublicId: string
    ): void {
        client.mutate<SyncPlaylistRemoveMediaMutationArgs>(
            SYNC_MUTATIONS.playlistRemoveMedia,
            { playlistPublicId, mediaPublicId }
        );
    },
};
