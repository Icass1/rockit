// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { PlaybackLyricsLineSchema } from "./playbackLyricsLine";

export const LyricsCorrectionContextResponseSchema = z.lazy(() =>
    z.object({
        provider: z.string(),
        publicId: z.string(),
        revision: z.string().nullable(),
        offset: z.number(),
        lines: z.array(z.lazy(() => PlaybackLyricsLineSchema)),
        syncStatus: z.union([
            z.literal("provider"),
            z.literal("approved"),
            z.literal("pending"),
        ]),
    })
);

export type LyricsCorrectionContextResponse = z.infer<
    typeof LyricsCorrectionContextResponseSchema
>;
