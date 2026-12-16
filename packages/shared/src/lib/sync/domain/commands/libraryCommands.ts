import type { MediaTypeName } from "@/dto";
import type {
    SyncLibraryAddMutationArgs,
    SyncLibraryRemoveMutationArgs,
} from "@/models/types/syncMutations";
import type { SyncMutator } from "@/lib/sync/domain/commands/playlistCommands";
import { SYNC_MUTATIONS } from "@/lib/sync/domain/mutations/syncMutationNames";
import { syncMediaTypeName } from "@/lib/sync/domain/selectors/mediaSelectors";

/**
 * Library writes as the UI calls them. Each one applies at once and is sent
 * to the server, which confirms or rejects it; none waits for the network.
 */
export const libraryCommands = {
    /**
     * Saves a media; ``type``, when known, lists it before the device holds
     * the media. Without it, the device's copy says what the media is.
     */
    add(
        client: SyncMutator,
        media: { publicId: string; type?: MediaTypeName | "station" }
    ): void {
        client.mutate<SyncLibraryAddMutationArgs>(SYNC_MUTATIONS.libraryAdd, {
            mediaPublicId: media.publicId,
            at: new Date().toISOString(),
            ...(media.type ? { type: syncMediaTypeName(media.type) } : {}),
        });
    },
    remove(client: SyncMutator, mediaPublicId: string): void {
        client.mutate<SyncLibraryRemoveMutationArgs>(
            SYNC_MUTATIONS.libraryRemove,
            { mediaPublicId }
        );
    },
};
