import { SyncLikeRowSchema, type SyncLikeRow } from "@/dto";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";
import { defineSyncTable } from "@/lib/sync/engine/syncDefinitions";

/**
 * The media the user likes, keyed by the media's public id. Only songs,
 * videos and stations can be liked, so each row points at a ``media`` row;
 * the server keeps those on the device for every like.
 */
export const likesTable = defineSyncTable<SyncLikeRow>({
    name: SYNC_TABLES.likes,
    schema: SyncLikeRowSchema,
    references: (row) => [{ table: SYNC_TABLES.media, key: row.publicId }],
});
