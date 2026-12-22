// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const CreateBookmarkRequestSchema = z.lazy(() =>
    z.object({
        mediaPublicId: z.string(),
        timestamp: z.number(),
        description: z.string().nullable().default(null),
        mode: z.enum([
            "NOTHING",
            "AUTOSKIP",
            "REPEAT_FROM_BEGINNING",
            "PREVIOUS_BOOKMARK",
        ]),
    })
);

export type CreateBookmarkRequest = z.infer<typeof CreateBookmarkRequestSchema>;
