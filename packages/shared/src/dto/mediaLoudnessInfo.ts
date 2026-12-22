// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const MediaLoudnessInfoSchema = z.lazy(() =>
    z.object({
        status: z.union([
            z.literal("ready"),
            z.literal("pending"),
            z.literal("silent"),
            z.literal("failed"),
            z.literal("disabled"),
        ]),
        integratedLufs: z.number().nullable().default(null),
        truePeakDbtp: z.number().nullable().default(null),
    })
);

export type MediaLoudnessInfo = z.infer<typeof MediaLoudnessInfoSchema>;
