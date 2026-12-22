// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SpotifyChartSummarySchema = z.lazy(() =>
    z.object({
        key: z.union([
            z.literal("spain"),
            z.literal("global"),
            z.literal("new-music-spain"),
        ]),
        imageUrl: z.string(),
        sourceUrl: z.string(),
    })
);

export type SpotifyChartSummary = z.infer<typeof SpotifyChartSummarySchema>;
