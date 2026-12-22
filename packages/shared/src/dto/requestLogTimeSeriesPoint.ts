// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const RequestLogTimeSeriesPointSchema = z.lazy(() =>
    z.object({
        timestamp: z.string(),
        count: z.number(),
        avgTimeMs: z.number(),
    })
);

export type RequestLogTimeSeriesPoint = z.infer<
    typeof RequestLogTimeSeriesPointSchema
>;
