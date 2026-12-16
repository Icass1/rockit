import type {
    MediaTypeName,
    SyncCollectionRow,
    SyncLibraryRow,
    SyncMediaRow,
} from "@/dto";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";
import type { SyncReader } from "@/lib/sync/engine/syncTypes";

/** The media type of a synced row, from whichever table holds it. */
export function syncMediaTypeOf(
    reader: Pick<SyncReader, "get">,
    publicId: string
): MediaTypeName | null {
    const library = reader.get<SyncLibraryRow>(SYNC_TABLES.library, publicId);
    if (library) return library.type;
    const media = reader.get<SyncMediaRow>(SYNC_TABLES.media, publicId);
    if (media)
        return media.media.type === "station" ? "radio" : media.media.type;
    const collection = reader.get<SyncCollectionRow>(
        SYNC_TABLES.collections,
        publicId
    );
    return collection ? collection.summary.type : null;
}
