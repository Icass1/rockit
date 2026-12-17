import type { MediaTypeName } from "@/dto";
import { syncIndexName } from "@/lib/sync/engine/syncDefinitions";

export const SYNC_TABLES = {
    library: "library",
    collections: "collections",
    media: "media",
    likes: "likes",
    albums: "albums",
    artists: "artists",
    bookmarks: "bookmarks",
} as const;

/** Secondary indexes of the synced tables, by full name. */
export const SYNC_INDEXES = {
    /** Library items by media type: ``song``, ``album``, ``playlist``… */
    libraryByType: syncIndexName(SYNC_TABLES.library, "byType"),
    /** Albums and playlists that hold a media, by the media's public id. */
    collectionsByEntry: syncIndexName(SYNC_TABLES.collections, "byEntry"),
    /** Songs by their album's public id. */
    mediaByAlbum: syncIndexName(SYNC_TABLES.media, "byAlbum"),
    /** Bookmarks by their media's public id. */
    bookmarksByMedia: syncIndexName(SYNC_TABLES.bookmarks, "byMedia"),
} as const;

/** The table that holds media of a given type. */
export function syncTableOf(type: MediaTypeName): string | null {
    if (type === "album" || type === "playlist") return SYNC_TABLES.collections;
    if (type === "song" || type === "video" || type === "radio")
        return SYNC_TABLES.media;
    return null;
}
