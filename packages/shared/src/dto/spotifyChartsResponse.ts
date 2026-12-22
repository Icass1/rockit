// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { SpotifyChartSummarySchema } from "./spotifyChartSummary";

export const SpotifyChartsResponseSchema = z.lazy(() =>
    z.object({
        charts: z.array(z.lazy(() => SpotifyChartSummarySchema)),
    })
);

export type SpotifyChartsResponse = z.infer<typeof SpotifyChartsResponseSchema>;
