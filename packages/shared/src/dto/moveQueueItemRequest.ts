// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const MoveQueueItemRequestSchema = z.lazy(() =>
    z.object({
        destinationIndex: z.number(),
        queueType: z.enum(["RANDOM", "SORTED"]),
    })
);

export type MoveQueueItemRequest = z.infer<typeof MoveQueueItemRequestSchema>;
