import type { SyncBookmarkRow } from "@/dto";
import type {
    SyncBookmarkAddMutationArgs,
    SyncBookmarkRemoveMutationArgs,
    SyncBookmarkUpdateMutationArgs,
} from "@/models/types/syncMutations";
import type { SyncMutator } from "@/lib/sync/domain/commands/playlistCommands";
import { SYNC_MUTATIONS } from "@/lib/sync/domain/mutations/syncMutationNames";
import { createSyncPublicId } from "@/lib/sync/domain/syncPublicId";

type BookmarkMode = SyncBookmarkRow["mode"];

/**
 * Bookmarks as the UI calls them. Each applies at once and is sent to the
 * server; none waits for the network.
 */
export const bookmarkCommands = {
    /** Adds a bookmark and returns its public id. */
    add(
        client: SyncMutator,
        bookmark: {
            mediaPublicId: string;
            timestamp: number;
            description?: string | null;
            mode?: BookmarkMode;
        }
    ): string {
        const publicId = createSyncPublicId();
        client.mutate<SyncBookmarkAddMutationArgs>(SYNC_MUTATIONS.bookmarkAdd, {
            publicId,
            mediaPublicId: bookmark.mediaPublicId,
            timestamp: bookmark.timestamp,
            description: bookmark.description ?? null,
            mode: bookmark.mode ?? "NOTHING",
            at: new Date().toISOString(),
        });
        return publicId;
    },
    /** Changes a bookmark's time, label or mode; fields left out keep their value. */
    update(
        client: SyncMutator,
        publicId: string,
        changes: {
            timestamp?: number;
            description?: string;
            mode?: BookmarkMode;
        }
    ): void {
        client.mutate<SyncBookmarkUpdateMutationArgs>(
            SYNC_MUTATIONS.bookmarkUpdate,
            {
                publicId,
                timestamp: changes.timestamp ?? null,
                description: changes.description ?? null,
                mode: changes.mode ?? null,
            }
        );
    },
    remove(client: SyncMutator, publicId: string): void {
        client.mutate<SyncBookmarkRemoveMutationArgs>(
            SYNC_MUTATIONS.bookmarkRemove,
            { publicId }
        );
    },
};
