import type { SyncLikeRow } from "@/dto";
import type { SyncMutation } from "@/models/interfaces/syncEngine";
import type {
    SyncLikeAddMutationArgs,
    SyncLikeRemoveMutationArgs,
} from "@/models/types/syncMutations";
import { SYNC_MUTATIONS } from "@/lib/sync/domain/mutations/syncMutationNames";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";
import { defineSyncMutation } from "@/lib/sync/engine/syncDefinitions";

/** The like mutations the client applies optimistically. */
export function likeMutations(): SyncMutation[] {
    const add = defineSyncMutation<SyncLikeAddMutationArgs>({
        name: SYNC_MUTATIONS.likeAdd,
        apply: (tx, args) => {
            for (const publicId of args.mediaPublicIds) {
                // A media already liked keeps its date, as on the server.
                if (tx.get(SYNC_TABLES.likes, publicId)) continue;
                tx.put<SyncLikeRow>(SYNC_TABLES.likes, publicId, {
                    publicId,
                    addedAt: args.at,
                });
            }
        },
    });

    const remove = defineSyncMutation<SyncLikeRemoveMutationArgs>({
        name: SYNC_MUTATIONS.likeRemove,
        apply: (tx, args) => {
            for (const publicId of args.mediaPublicIds)
                tx.delete(SYNC_TABLES.likes, publicId);
        },
    });

    return [add, remove];
}
