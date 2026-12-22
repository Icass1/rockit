// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const CurrentQueueMessageRequestItemSchema = z.lazy(() =>
    z.object({
        startTimeMs: z.number().nullable().default(null),
        endTimeMs: z.number().nullable().default(null),
        mediaPublicId: z.string(),
        listPublicId: z.string().nullable().default(null),
        queueMediaId: z.number(),
        randomIndex: z.number(),
        sortedIndex: z.number(),
    })
);

export type CurrentQueueMessageRequestItem = z.infer<
    typeof CurrentQueueMessageRequestItemSchema
>;
