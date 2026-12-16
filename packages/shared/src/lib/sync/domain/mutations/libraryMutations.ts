import type { SyncLibraryRow } from "@/dto";
import type { SyncMutation } from "@/models/interfaces/syncEngine";
import type {
    SyncLibraryAddMutationArgs,
    SyncLibraryRemoveMutationArgs,
} from "@/models/types/syncMutations";
import { SYNC_MUTATIONS } from "@/lib/sync/domain/mutations/syncMutationNames";
import { syncMediaTypeOf } from "@/lib/sync/domain/selectors/mediaSelectors";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";
import { defineSyncMutation } from "@/lib/sync/engine/syncDefinitions";

/** The library mutations the client applies optimistically. */
export function libraryMutations(): SyncMutation[] {
    const add = defineSyncMutation<SyncLibraryAddMutationArgs>({
        name: SYNC_MUTATIONS.libraryAdd,
        apply: (tx, args) => {
            if (tx.get(SYNC_TABLES.library, args.mediaPublicId)) return;
            // Without a type the row cannot be listed: the server's row comes instead.
            const type = syncMediaTypeOf(tx, args.mediaPublicId) ?? args.type;
            if (!type) return;
            // The row points at the media; the engine fetches it if the
            // device does not hold it yet.
            tx.put<SyncLibraryRow>(SYNC_TABLES.library, args.mediaPublicId, {
                publicId: args.mediaPublicId,
                type,
                addedAt: args.at,
            });
        },
    });

    const remove = defineSyncMutation<SyncLibraryRemoveMutationArgs>({
        name: SYNC_MUTATIONS.libraryRemove,
        apply: (tx, args) => {
            tx.delete(SYNC_TABLES.library, args.mediaPublicId);
        },
    });

    return [add, remove];
}
