// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const AudioStreamInfoSchema = z.lazy(() =>
    z.object({
        codec: z.string().nullable().default(null),
        profile: z.string().nullable().default(null),
        sampleRateHz: z.number().nullable().default(null),
        bitrateBps: z.number().nullable().default(null),
        bitDepth: z.number().nullable().default(null),
        channels: z.number().nullable().default(null),
        channelLayout: z.string().nullable().default(null),
        lossless: z.boolean().nullable().default(null),
        language: z.string().nullable().default(null),
    })
);

export type AudioStreamInfo = z.infer<typeof AudioStreamInfoSchema>;
