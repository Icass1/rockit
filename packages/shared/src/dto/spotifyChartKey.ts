// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SpotifyChartKeySchema = z.union([
    z.literal("spain"),
    z.literal("global"),
    z.literal("new-music-spain"),
]);

export type SpotifyChartKey = z.infer<typeof SpotifyChartKeySchema>;
