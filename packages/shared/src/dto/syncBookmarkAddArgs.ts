// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncBookmarkAddArgsSchema = z.lazy(() =>
    z.object({
        publicId: z.string(),
        mediaPublicId: z.string(),
        timestamp: z.number(),
        description: z.string().nullable(),
        mode: z.union([
            z.literal("NOTHING"),
            z.literal("AUTOSKIP"),
            z.literal("REPEAT_FROM_BEGINNING"),
            z.literal("PREVIOUS_BOOKMARK"),
        ]),
    })
);

export type SyncBookmarkAddArgs = z.infer<typeof SyncBookmarkAddArgsSchema>;
