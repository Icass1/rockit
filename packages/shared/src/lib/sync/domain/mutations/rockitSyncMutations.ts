import type { RockitSyncViewer } from "@/models/types/syncMutations";
import { playlistMutations } from "@/lib/sync/domain/mutations/playlistMutations";
import type { SyncMutation } from "@/lib/sync/engine/syncTypes";

/** Every mutation the client applies optimistically, for one signed-in user. */
export function rockitSyncMutations(viewer: RockitSyncViewer): SyncMutation[] {
    return [...playlistMutations(viewer)];
}
