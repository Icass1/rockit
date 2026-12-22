// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const StatsHeatmapCellResponseSchema = z.lazy(() =>
    z.object({
        hour: z.number(),
        day: z.number(),
        value: z.number(),
    })
);

export type StatsHeatmapCellResponse = z.infer<
    typeof StatsHeatmapCellResponseSchema
>;
