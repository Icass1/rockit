// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const BookmarkResponseSchema = z.lazy(() =>
    z.object({
        publicId: z.string(),
        mediaPublicId: z.string(),
        timestamp: z.number(),
        description: z.string().nullable(),
        mode: z.enum([
            "NOTHING",
            "AUTOSKIP",
            "REPEAT_FROM_BEGINNING",
            "PREVIOUS_BOOKMARK",
        ]),
        dateAdded: z.iso.datetime(),
        dateUpdated: z.iso.datetime(),
    })
);

export type BookmarkResponse = z.infer<typeof BookmarkResponseSchema>;
