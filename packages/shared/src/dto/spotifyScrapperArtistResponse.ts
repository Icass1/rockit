// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SpotifyScrapperArtistResponseSchema = z.lazy(() =>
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
        genres: z.array(z.string()),
    })
);

export type SpotifyScrapperArtistResponse = z.infer<
    typeof SpotifyScrapperArtistResponseSchema
>;
