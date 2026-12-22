// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { AudioLoudnessResponseSchema } from "./audioLoudnessResponse";
import { BaseArtistResponseSchema } from "./baseArtistResponse";

export const BaseVideoResponseSchema = z.lazy(() =>
    z.object({
        type: z.union([z.literal("video")]).default("video"),
        genre: z.string().nullable().default(null),
        provider: z.string(),
        publicId: z.string(),
        providerUrl: z.string(),
        name: z.string(),
        videoUrl: z.string().nullable().default(null),
        audioUrl: z.string().nullable().default(null),
        imageUrl: z.string(),
        dominantColor: z.string(),
        duration_ms: z.number().nullable(),
        artists: z.array(z.lazy(() => BaseArtistResponseSchema)),
        downloaded: z.boolean(),
        loudness: z
            .lazy(() => AudioLoudnessResponseSchema)
            .nullable()
            .default(null),
    })
);

export type BaseVideoResponse = z.infer<typeof BaseVideoResponseSchema>;
