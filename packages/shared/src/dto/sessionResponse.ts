// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SessionResponseSchema = z.lazy(() =>
    z.object({
        showListeningHeatmap: z.boolean().default(true),
        normalizeLoudness: z.boolean().default(true),
        mobileStartInLibrary: z.boolean().default(false),
        theme: z
            .union([z.literal("dark"), z.literal("light"), z.literal("system")])
            .default("dark"),
        publicId: z.string(),
        username: z.string(),
        image: z.string(),
        admin: z.boolean(),
        queueType: z.enum(["RANDOM", "SORTED"]),
        repeatMode: z.enum(["OFF", "ONE", "ALL"]),
        currentTimeMs: z.number().nullable(),
        volume: z.number().default(1),
        autoAddToLibrary: z.boolean().default(false),
    })
);

export type SessionResponse = z.infer<typeof SessionResponseSchema>;
