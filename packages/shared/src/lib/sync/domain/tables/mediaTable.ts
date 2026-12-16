import { SyncMediaRowSchema, type SyncMediaRow } from "@/dto";
import { SYNC_TABLES } from "@/lib/sync/domain/tables/syncTableNames";
import { defineSyncTable } from "@/lib/sync/engine/syncTypes";

/** Songs, videos and stations. */
export const mediaTable = defineSyncTable<SyncMediaRow>({
    name: SYNC_TABLES.media,
    schema: SyncMediaRowSchema,
    indexes: {
        byAlbum: (row) =>
            row.media.type === "song" ? row.media.album.publicId : null,
    },
});
