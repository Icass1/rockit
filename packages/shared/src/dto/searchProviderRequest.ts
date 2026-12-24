// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SearchProviderRequestSchema = z.object({
    query: z.string(),
    providerId: z.string(),
    limit: z.number().default(15),
    mediaType: z
        .union([
            z.literal("artist"),
            z.literal("album"),
            z.literal("playlist"),
            z.literal("song"),
            z.literal("video"),
            z.literal("radio"),
        ])
        .nullable()
        .default(null),
});

export type SearchProviderRequest = z.infer<typeof SearchProviderRequestSchema>;
