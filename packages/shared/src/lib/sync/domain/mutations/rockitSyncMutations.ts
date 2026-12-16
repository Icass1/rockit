import type { SyncMutation } from "@/models/interfaces/syncEngine";
import type { RockitSyncViewer } from "@/models/types/syncMutations";
import { libraryMutations } from "@/lib/sync/domain/mutations/libraryMutations";
import { playlistMutations } from "@/lib/sync/domain/mutations/playlistMutations";

/** Every mutation the client applies optimistically, for one signed-in user. */
export function rockitSyncMutations(viewer: RockitSyncViewer): SyncMutation[] {
    return [...playlistMutations(viewer), ...libraryMutations()];
}
