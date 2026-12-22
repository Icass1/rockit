// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { AudioLoudnessResponseSchema } from "./audioLoudnessResponse";
import { BaseAlbumWithoutSongsResponseSchema } from "./baseAlbumWithoutSongsResponse";
import { BaseArtistResponseSchema } from "./baseArtistResponse";

export const SpotifyScrapperTrackResponseSchema = z.lazy(() =>
    z.object({
        type: z.union([z.literal("song")]).default("song"),
        explicit: z.boolean().nullable().default(null),
        explicitSource: z.string().nullable().default(null),
        genre: z.string().nullable().default(null),
        provider: z.string(),
        publicId: z.string(),
        providerUrl: z.string(),
        name: z.string(),
        artists: z.array(z.lazy(() => BaseArtistResponseSchema)),
        audioUrl: z.string().nullable(),
        downloaded: z.boolean(),
        imageUrl: z.string(),
        dominantColor: z.string(),
        duration_ms: z.number(),
        discNumber: z.number(),
        trackNumber: z.number(),
        loudness: z
            .lazy(() => AudioLoudnessResponseSchema)
            .nullable()
            .default(null),
        album: z.lazy(() => BaseAlbumWithoutSongsResponseSchema),
        spotifyId: z.string(),
    })
);

export type SpotifyScrapperTrackResponse = z.infer<
    typeof SpotifyScrapperTrackResponseSchema
>;
