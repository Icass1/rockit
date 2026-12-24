// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const UpdateLibraryPreferencesRequestSchema = z.object({
    view: z.union([
        z.literal("masonry"),
        z.literal("grid"),
        z.literal("folders"),
    ]),
    sort: z.union([
        z.literal("default"),
        z.literal("asc"),
        z.literal("desc"),
        z.literal("recent"),
    ]),
    filter: z.union([
        z.literal("all"),
        z.literal("albums"),
        z.literal("playlists"),
        z.literal("songs"),
        z.literal("videos"),
        z.literal("stations"),
        z.literal("shared"),
        z.literal("offline"),
    ]),
});

export type UpdateLibraryPreferencesRequest = z.infer<
    typeof UpdateLibraryPreferencesRequestSchema
>;
