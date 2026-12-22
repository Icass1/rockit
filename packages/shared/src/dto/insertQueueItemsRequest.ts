// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { QueueTimeBoundsSchema } from "./queueTimeBounds";

export const InsertQueueItemsRequestSchema = z.lazy(() =>
    z.object({
        mediaPublicIds: z.array(z.string()),
        listPublicId: z.string().nullable().default(null),
        position: z.union([
            z.literal("TOP"),
            z.literal("NEXT"),
            z.literal("RANDOM"),
            z.literal("END"),
        ]),
        timeBounds: z
            .array(z.lazy(() => QueueTimeBoundsSchema))
            .nullable()
            .default(null),
    })
);

export type InsertQueueItemsRequest = z.infer<
    typeof InsertQueueItemsRequestSchema
>;
