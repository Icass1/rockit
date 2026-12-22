// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const QueueTypeMessageSchema = z.lazy(() =>
    z.object({
        type: z.union([z.literal("queue_type")]).default("queue_type"),
        queueType: z.enum(["RANDOM", "SORTED"]),
        refreshQueue: z.boolean().default(false),
    })
);

export type QueueTypeMessage = z.infer<typeof QueueTypeMessageSchema>;
