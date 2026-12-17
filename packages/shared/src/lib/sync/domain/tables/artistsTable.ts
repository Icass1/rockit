import { BaseArtistResponseSchema, type BaseArtistResponse } from "@/dto";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";
import { defineSyncTable } from "@/lib/sync/engine/syncDefinitions";

/**
 * The artists of synced songs, videos and albums, each kept once. The server
 * sends them with the rows that credit them.
 */
export const artistsTable = defineSyncTable<BaseArtistResponse>({
    name: SYNC_TABLES.artists,
    schema: BaseArtistResponseSchema,
});
