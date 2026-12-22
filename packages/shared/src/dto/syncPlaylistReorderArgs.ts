// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncPlaylistReorderArgsSchema = z.lazy(() =>
    z.object({
        playlistPublicId: z.string(),
        mediaPublicId: z.string(),
        beforeMediaPublicId: z.string().nullable(),
    })
);

export type SyncPlaylistReorderArgs = z.infer<
    typeof SyncPlaylistReorderArgsSchema
>;
