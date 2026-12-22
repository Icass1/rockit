// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncAlbumRowSchema = z.lazy(() =>
    z.object({
        type: z.union([z.literal("album")]).default("album"),
        genre: z.string().nullable().default(null),
        provider: z.string(),
        publicId: z.string(),
        url: z.string(),
        providerUrl: z.string(),
        name: z.string(),
        artistPublicIds: z.array(z.string()),
        releaseDate: z.string(),
        imageUrl: z.string(),
        dominantColor: z.string(),
        undownloadedCount: z.number().default(0),
    })
);

export type SyncAlbumRow = z.infer<typeof SyncAlbumRowSchema>;
