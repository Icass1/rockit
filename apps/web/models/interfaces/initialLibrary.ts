import type { UserStatsResponse } from "@/dto";
import type { SyncLibraryItems } from "@/models/interfaces/syncLibrary";

/** What the server renders the library with until the synced copy is read. */
export interface InitialLibrary {
    /** The newest items of each kind: as many as the page first shows. */
    items: SyncLibraryItems;
    /** Null when the server did not wait for them. */
    topAlbums: UserStatsResponse["topAlbums"] | null;
}
