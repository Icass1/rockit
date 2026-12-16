import { selectLibraryItems } from "@rockit/shared/lib/sync/domain/selectors/librarySelectors";
import type { SyncLibraryItems } from "@rockit/shared/models/interfaces/syncLibrary";
import { useSyncQuery } from "./useSyncQuery";

/**
 * The signed-in user's library by kind, newest first, from the local copy.
 * Re-renders only when a library row or a row it lists changes.
 */
export function useLibrary(): SyncLibraryItems {
    return useSyncQuery(selectLibraryItems, []);
}
