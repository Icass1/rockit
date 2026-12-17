import { SyncMediaRowSchema, type SyncMediaRow } from "@/dto";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";
import { defineSyncTable } from "@/lib/sync/engine/syncDefinitions";

/**
 * Songs, videos and stations. A song names its album and artists by id; read
 * it whole with ``selectPlayable``.
 */
export const mediaTable = defineSyncTable<SyncMediaRow>({
    name: SYNC_TABLES.media,
    schema: SyncMediaRowSchema,
    indexes: {
        byAlbum: (row) =>
            row.media.type === "song" ? row.media.albumPublicId : null,
    },
});
