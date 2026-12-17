import { SyncAlbumRowSchema, type SyncAlbumRow } from "@/dto";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";
import { defineSyncTable } from "@/lib/sync/engine/syncDefinitions";

/**
 * The albums of synced songs, each kept once instead of inside every song.
 * The server sends a song's album row with the song, so it declares no
 * reference: fetching an album's id would bring the album as a collection.
 */
export const albumsTable = defineSyncTable<SyncAlbumRow>({
    name: SYNC_TABLES.albums,
    schema: SyncAlbumRowSchema,
});
