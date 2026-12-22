// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const VideoStreamInfoSchema = z.lazy(() =>
    z.object({
        codec: z.string().nullable().default(null),
        profile: z.string().nullable().default(null),
        width: z.number().nullable().default(null),
        height: z.number().nullable().default(null),
        frameRate: z.number().nullable().default(null),
        bitrateBps: z.number().nullable().default(null),
        bitDepth: z.number().nullable().default(null),
        pixelFormat: z.string().nullable().default(null),
        aspectRatio: z.string().nullable().default(null),
        colorSpace: z.string().nullable().default(null),
        colorTransfer: z.string().nullable().default(null),
        colorPrimaries: z.string().nullable().default(null),
    })
);

export type VideoStreamInfo = z.infer<typeof VideoStreamInfoSchema>;
