import type { MediaTypeName } from "@/dto";
import type {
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
import { syncMediaTypeName } from "@/lib/sync/domain/selectors/mediaSelectors";
import { createSyncPublicId } from "@/lib/sync/domain/syncPublicId";
import type { SyncClient } from "@/lib/sync/engine/syncClient";

/** The client operations domain commands need. */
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
    /**
     * Appends a media; ``type``, when known, shows the entry before the
     * device holds the media.
     */
    addMedia(
        client: SyncMutator,
        playlistPublicId: string,
        mediaPublicId: string,
        type?: MediaTypeName | "station"
    ): void {
        client.mutate<SyncPlaylistAddMediaMutationArgs>(
            SYNC_MUTATIONS.playlistAddMedia,
            {
                playlistPublicId,
                mediaPublicId,
                at: new Date().toISOString(),
                ...(type ? { type: syncMediaTypeName(type) } : {}),
            }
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
    delete(client: SyncMutator, publicId: string): void {
        client.mutate<SyncPlaylistDeleteMutationArgs>(
            SYNC_MUTATIONS.playlistDelete,
            { publicId }
        );
    },
    /** Moves an entry before another entry, or to the end when that is null. */
    reorder(
        client: SyncMutator,
        playlistPublicId: string,
        mediaPublicId: string,
        beforeMediaPublicId: string | null
    ): void {
        client.mutate<SyncPlaylistReorderMutationArgs>(
            SYNC_MUTATIONS.playlistReorder,
            { playlistPublicId, mediaPublicId, beforeMediaPublicId }
        );
    },
    /** Hides an entry from the signed-in user only, or shows it again. */
    setDisabled(
        client: SyncMutator,
        playlistPublicId: string,
        mediaPublicId: string,
        disabled: boolean
    ): void {
        client.mutate<SyncPlaylistSetDisabledMutationArgs>(
            SYNC_MUTATIONS.playlistSetDisabled,
            { playlistPublicId, mediaPublicId, disabled }
        );
    },
    addContributor(
        client: SyncMutator,
        playlistPublicId: string,
        user: { publicId: string; username: string },
        role: SyncPlaylistAddContributorMutationArgs["role"]
    ): void {
        client.mutate<SyncPlaylistAddContributorMutationArgs>(
            SYNC_MUTATIONS.playlistAddContributor,
            {
                playlistPublicId,
                userPublicId: user.publicId,
                username: user.username,
                role,
            }
        );
    },
    removeContributor(
        client: SyncMutator,
        playlistPublicId: string,
        userPublicId: string
    ): void {
        client.mutate<SyncPlaylistRemoveContributorMutationArgs>(
            SYNC_MUTATIONS.playlistRemoveContributor,
            { playlistPublicId, userPublicId }
        );
    },
};
