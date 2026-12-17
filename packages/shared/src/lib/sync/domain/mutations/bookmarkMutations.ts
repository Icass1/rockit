import type { SyncBookmarkRow } from "@/dto";
import type { SyncMutation } from "@/models/interfaces/syncEngine";
import type {
    SyncBookmarkAddMutationArgs,
    SyncBookmarkRemoveMutationArgs,
    SyncBookmarkUpdateMutationArgs,
} from "@/models/types/syncMutations";
import { SYNC_MUTATIONS } from "@/lib/sync/domain/mutations/syncMutationNames";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";
import { defineSyncMutation } from "@/lib/sync/engine/syncDefinitions";

/** The bookmark mutations the client applies optimistically. */
export function bookmarkMutations(): SyncMutation[] {
    const add = defineSyncMutation<SyncBookmarkAddMutationArgs>({
        name: SYNC_MUTATIONS.bookmarkAdd,
        apply: (tx, args) => {
            // Adding again changes nothing, as on the server.
            if (tx.get(SYNC_TABLES.bookmarks, args.publicId)) return;
            tx.put<SyncBookmarkRow>(SYNC_TABLES.bookmarks, args.publicId, {
                publicId: args.publicId,
                mediaPublicId: args.mediaPublicId,
                timestamp: args.timestamp,
                description: args.description,
                mode: args.mode,
                addedAt: args.at,
            });
        },
    });

    const update = defineSyncMutation<SyncBookmarkUpdateMutationArgs>({
        name: SYNC_MUTATIONS.bookmarkUpdate,
        apply: (tx, args) => {
            const row = tx.get<SyncBookmarkRow>(
                SYNC_TABLES.bookmarks,
                args.publicId
            );
            if (!row) return;
            // A field left out keeps its value, as on the server.
            tx.put<SyncBookmarkRow>(SYNC_TABLES.bookmarks, args.publicId, {
                ...row,
                timestamp: args.timestamp ?? row.timestamp,
                description: args.description ?? row.description,
                mode: args.mode ?? row.mode,
            });
        },
    });

    const remove = defineSyncMutation<SyncBookmarkRemoveMutationArgs>({
        name: SYNC_MUTATIONS.bookmarkRemove,
        apply: (tx, args) => tx.delete(SYNC_TABLES.bookmarks, args.publicId),
    });

    return [add, update, remove];
}
