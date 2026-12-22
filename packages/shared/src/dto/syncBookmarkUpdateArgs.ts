// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncBookmarkUpdateArgsSchema = z.lazy(() =>
    z.object({
        publicId: z.string(),
        timestamp: z.number().nullable().default(null),
        description: z.string().nullable().default(null),
        mode: z
            .union([
                z.literal("NOTHING"),
                z.literal("AUTOSKIP"),
                z.literal("REPEAT_FROM_BEGINNING"),
                z.literal("PREVIOUS_BOOKMARK"),
            ])
            .nullable()
            .default(null),
    })
);

export type SyncBookmarkUpdateArgs = z.infer<
    typeof SyncBookmarkUpdateArgsSchema
>;
