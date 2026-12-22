// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncMetricSummarySchema = z.lazy(() =>
    z.object({
        count: z.number(),
        total: z.number(),
        mean: z.number(),
        max: z.number(),
        last: z.number(),
    })
);

export type SyncMetricSummary = z.infer<typeof SyncMetricSummarySchema>;
