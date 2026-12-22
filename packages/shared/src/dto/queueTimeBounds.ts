// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const QueueTimeBoundsSchema = z.lazy(() =>
    z.object({
        startTimeMs: z.number().nullable().default(null),
        endTimeMs: z.number().nullable().default(null),
    })
);

export type QueueTimeBounds = z.infer<typeof QueueTimeBoundsSchema>;
