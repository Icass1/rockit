// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { AudioStreamInfoSchema } from "./audioStreamInfo";
import { MediaLoudnessInfoSchema } from "./mediaLoudnessInfo";
import { VideoStreamInfoSchema } from "./videoStreamInfo";

export const MediaInfoResponseSchema = z.lazy(() =>
    z.object({
        status: z
            .union([
                z.literal("ready"),
                z.literal("unavailable"),
                z.literal("error"),
            ])
            .default("unavailable"),
        container: z.string().nullable().default(null),
        sizeBytes: z.number().nullable().default(null),
        durationMs: z.number().nullable().default(null),
        bitrateBps: z.number().nullable().default(null),
        audioStreams: z.array(z.lazy(() => AudioStreamInfoSchema)).default([]),
        videoStreams: z.array(z.lazy(() => VideoStreamInfoSchema)).default([]),
        loudness: z
            .lazy(() => MediaLoudnessInfoSchema)
            .nullable()
            .default(null),
    })
);

export type MediaInfoResponse = z.infer<typeof MediaInfoResponseSchema>;
