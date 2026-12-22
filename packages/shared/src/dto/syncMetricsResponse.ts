// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { SyncMetricSummarySchema } from "./syncMetricSummary";
import { SyncMutationMetricsSchema } from "./syncMutationMetrics";

export const SyncMetricsResponseSchema = z.lazy(() =>
    z.object({
        since: z.iso.datetime(),
        openConnections: z.number(),
        bootstrapSeconds: z.lazy(() => SyncMetricSummarySchema),
        bootstrapRows: z.lazy(() => SyncMetricSummarySchema),
        catchUpOps: z.lazy(() => SyncMetricSummarySchema),
        mutations: z.array(z.lazy(() => SyncMutationMetricsSchema)),
        logLength: z.number(),
    })
);

export type SyncMetricsResponse = z.infer<typeof SyncMetricsResponseSchema>;
