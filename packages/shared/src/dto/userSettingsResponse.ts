// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const UserSettingsResponseSchema = z.lazy(() =>
    z.object({
        showListeningHeatmap: z.boolean().default(true),
        normalizeLoudness: z.boolean().default(true),
        mobileStartInLibrary: z.boolean().default(false),
        theme: z
            .union([z.literal("dark"), z.literal("light"), z.literal("system")])
            .default("dark"),
        username: z.string(),
        lang: z.string(),
        crossfade: z.number(),
        volume: z.number().default(1),
        queueType: z.enum(["RANDOM", "SORTED"]),
        repeatMode: z.enum(["OFF", "ONE", "ALL"]),
    })
);

export type UserSettingsResponse = z.infer<typeof UserSettingsResponseSchema>;
