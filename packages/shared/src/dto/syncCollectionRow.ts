// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { BaseAlbumWithoutSongsResponseSchema } from "./baseAlbumWithoutSongsResponse";
import { BasePlaylistWithoutMediasResponseSchema } from "./basePlaylistWithoutMediasResponse";
import { SyncCollectionEntrySchema } from "./syncCollectionEntry";

export const SyncCollectionRowSchema = z.lazy(() =>
    z.object({
        publicId: z.string(),
        summary: z.union([
            z.lazy(() => BaseAlbumWithoutSongsResponseSchema),
            z.lazy(() => BasePlaylistWithoutMediasResponseSchema),
        ]),
        entries: z.array(z.lazy(() => SyncCollectionEntrySchema)),
    })
);

export type SyncCollectionRow = z.infer<typeof SyncCollectionRowSchema>;
