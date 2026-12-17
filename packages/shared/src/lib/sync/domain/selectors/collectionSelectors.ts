import type { SyncCollectionRow } from "@/dto";
import type { SyncCollectionView } from "@/models/interfaces/syncCollection";
import type { SyncReader } from "@/models/interfaces/syncEngine";
import type { TMedia } from "@/models/types/media";
import { selectPlayable } from "@/lib/sync/domain/selectors/catalogSelectors";
import {
    SYNC_TABLES,
    syncTableOf,
} from "@/lib/sync/domain/tables/syncTableNames";

/**
 * An album or playlist with its entries in order, or ``null`` while the
 * device does not hold it. Reads the collection's row and only the rows its
 * entries point at, so it re-runs when one of them changes or arrives.
 */
export function selectCollection(
    reader: SyncReader,
    publicId: string
): SyncCollectionView | null {
    const row = reader.get<SyncCollectionRow>(
        SYNC_TABLES.collections,
        publicId
    );
    if (!row) return null;
    const media: TMedia[] = [];
    for (const entry of row.entries) {
        const table = syncTableOf(entry.type);
        if (table === SYNC_TABLES.media) {
            const item = selectPlayable(reader, entry.publicId);
            if (item) media.push(item);
        } else if (table === SYNC_TABLES.collections) {
            const item = reader.get<SyncCollectionRow>(table, entry.publicId);
            if (item) media.push(item.summary);
        }
    }
    return { summary: row.summary, media };
}
