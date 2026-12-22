// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const AddFromUrlRequestSchema = z.lazy(() =>
    z.object({
        url: z.string(),
        addToLibrary: z.boolean(),
        addToPlaylist: z.boolean(),
        playlistPublicId: z.string().nullable().default(null),
    })
);

export type AddFromUrlRequest = z.infer<typeof AddFromUrlRequestSchema>;
