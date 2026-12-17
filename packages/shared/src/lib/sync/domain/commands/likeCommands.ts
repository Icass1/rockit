import type {
    SyncLikeAddMutationArgs,
    SyncLikeRemoveMutationArgs,
} from "@/models/types/syncMutations";
import type { SyncMutator } from "@/lib/sync/domain/commands/playlistCommands";
import { SYNC_MUTATIONS } from "@/lib/sync/domain/mutations/syncMutationNames";

/**
 * Likes as the UI calls them. Each applies at once and is sent to the
 * server; none waits for the network.
 */
export const likeCommands = {
    /** Likes media; those already liked keep their date. */
    like(client: SyncMutator, mediaPublicIds: string[]): void {
        if (mediaPublicIds.length === 0) return;
        client.mutate<SyncLikeAddMutationArgs>(SYNC_MUTATIONS.likeAdd, {
            mediaPublicIds,
            at: new Date().toISOString(),
        });
    },
    unlike(client: SyncMutator, mediaPublicIds: string[]): void {
        if (mediaPublicIds.length === 0) return;
        client.mutate<SyncLikeRemoveMutationArgs>(SYNC_MUTATIONS.likeRemove, {
            mediaPublicIds,
        });
    },
    /** Likes one media, or stops liking it, from what it is now. */
    toggle(client: SyncMutator, mediaPublicId: string, liked: boolean): void {
        if (liked) likeCommands.unlike(client, [mediaPublicId]);
        else likeCommands.like(client, [mediaPublicId]);
    },
};
