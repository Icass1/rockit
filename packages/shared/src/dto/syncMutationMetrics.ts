// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { SyncMetricSummarySchema } from "./syncMetricSummary";

export const SyncMutationMetricsSchema = z.lazy(() =>
    z.object({
        name: z.string(),
        latencyMs: z.lazy(() => SyncMetricSummarySchema),
        rejections: z.record(z.string(), z.number()),
    })
);

export type SyncMutationMetrics = z.infer<typeof SyncMutationMetricsSchema>;
