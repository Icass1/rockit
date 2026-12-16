import type {
    MediaTypeName,
    SyncCollectionRow,
    SyncLibraryRow,
    SyncMediaRow,
} from "@/dto";
import type { SyncReader } from "@/models/interfaces/syncEngine";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";

/** The media type of a synced row, from whichever table holds it. */
export function syncMediaTypeOf(
    reader: Pick<SyncReader, "get">,
    publicId: string
): MediaTypeName | null {
    const library = reader.get<SyncLibraryRow>(SYNC_TABLES.library, publicId);
    if (library) return library.type;
    const media = reader.get<SyncMediaRow>(SYNC_TABLES.media, publicId);
    if (media) return syncMediaTypeName(media.media.type);
    const collection = reader.get<SyncCollectionRow>(
        SYNC_TABLES.collections,
        publicId
    );
    return collection ? collection.summary.type : null;
}

/** The sync media type of a media type as API responses name it. */
export function syncMediaTypeName(
    type: MediaTypeName | "station"
): MediaTypeName {
    return type === "station" ? "radio" : type;
}
