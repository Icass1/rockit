// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const BaseArtistResponseSchema = z.lazy(() =>
    z.object({
        type: z.union([z.literal("artist")]).default("artist"),
        genre: z.string().nullable().default(null),
        provider: z.string(),
        publicId: z.string(),
        url: z.string(),
        providerUrl: z.string(),
        name: z.string(),
        imageUrl: z.string(),
        dominantColor: z.string(),
    })
);

export type BaseArtistResponse = z.infer<typeof BaseArtistResponseSchema>;
