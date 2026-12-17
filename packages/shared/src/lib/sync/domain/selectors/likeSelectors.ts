import type { SyncCollectionRow, SyncLikeRow } from "@/dto";
import type { SyncReader } from "@/models/interfaces/syncEngine";
import type { SyncCollectionLikes } from "@/models/interfaces/syncLikes";
import type { TMedia } from "@/models/types/media";
import { selectPlayable } from "@/lib/sync/domain/selectors/catalogSelectors";
import {
    SYNC_TABLES,
    syncTableOf,
} from "@/lib/sync/domain/tables/syncTableNames";

/** Whether the user likes a media. Reads that one row, so other likes do not re-run it. */
export function selectIsLiked(reader: SyncReader, publicId: string): boolean {
    return reader.has(SYNC_TABLES.likes, publicId);
}

/**
 * The liked media, most recently liked first, skipping any whose row has not
 * arrived yet. Lists the likes table, so it re-runs on any like.
 */
export function selectLikedMedia(reader: SyncReader): TMedia[] {
    const likes = [...reader.list<SyncLikeRow>(SYNC_TABLES.likes)].sort(
        (a, b) => (a.addedAt < b.addedAt ? 1 : a.addedAt > b.addedAt ? -1 : 0)
    );
    const media: TMedia[] = [];
    for (const like of likes) {
        const item = selectPlayable(reader, like.publicId);
        if (item) media.push(item);
    }
    return media;
}

/**
 * Which playable entries of an album or playlist the user likes, or ``null``
 * while the device does not hold it. Reads the collection's row and one like
 * row per entry.
 */
export function selectCollectionLikes(
    reader: SyncReader,
    publicId: string
): SyncCollectionLikes | null {
    const row = reader.get<SyncCollectionRow>(
        SYNC_TABLES.collections,
        publicId
    );
    if (!row) return null;
    return selectLikesOf(
        reader,
        row.entries
            .filter((entry) => syncTableOf(entry.type) === SYNC_TABLES.media)
            .map((entry) => entry.publicId)
    );
}

/** Which of the given media the user likes. Reads one like row per media. */
export function selectLikesOf(
    reader: SyncReader,
    ids: string[]
): SyncCollectionLikes {
    const liked = ids.filter((id) => reader.has(SYNC_TABLES.likes, id));
    return {
        ids,
        allLiked: ids.length > 0 && liked.length === ids.length,
        anyLiked: liked.length > 0,
    };
}
