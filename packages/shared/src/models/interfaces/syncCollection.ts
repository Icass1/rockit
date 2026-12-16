import type { SyncCollectionRow } from "@/dto";
import type { TMedia } from "@/models/types/media";

/** An album or playlist read from the synced rows, ready to list. */
export interface SyncCollectionView {
    summary: SyncCollectionRow["summary"];
    /** The entries in order; entries whose row has not arrived yet are left out. */
    media: TMedia[];
}
