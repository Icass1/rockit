// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SessionResponseSchema = z.object({
    showListeningHeatmap: z.boolean().default(true),
    normalizeLoudness: z.boolean().default(true),
    mobileStartInLibrary: z.boolean().default(false),
    theme: z
        .union([z.literal("dark"), z.literal("light"), z.literal("system")])
        .default("dark"),
    libraryView: z
        .union([z.literal("masonry"), z.literal("grid"), z.literal("folders")])
        .default("masonry"),
    librarySort: z
        .union([
            z.literal("default"),
            z.literal("asc"),
            z.literal("desc"),
            z.literal("recent"),
        ])
        .default("default"),
    libraryFilter: z
        .union([
            z.literal("all"),
            z.literal("albums"),
            z.literal("playlists"),
            z.literal("songs"),
            z.literal("videos"),
            z.literal("stations"),
            z.literal("shared"),
            z.literal("offline"),
        ])
        .default("all"),
    username: z.string(),
    image: z.string(),
    admin: z.boolean(),
    queueType: z.enum(["RANDOM", "SORTED"]),
    repeatMode: z.enum(["OFF", "ONE", "ALL"]),
    currentTimeMs: z.number().nullable(),
    volume: z.number().default(1),
    autoAddToLibrary: z.boolean().default(false),
});

export type SessionResponse = z.infer<typeof SessionResponseSchema>;
