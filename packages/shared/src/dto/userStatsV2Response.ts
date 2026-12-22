// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { BaseSongWithAlbumResponseSchema } from "./baseSongWithAlbumResponse";
import { BaseVideoResponseSchema } from "./baseVideoResponse";
import { StatsHeatmapCellResponseSchema } from "./statsHeatmapCellResponse";
import { StatsInsightsResponseSchema } from "./statsInsightsResponse";
import { StatsMinutesEntryResponseSchema } from "./statsMinutesEntryResponse";
import { StatsRankedItemResponseSchema } from "./statsRankedItemResponse";
import { StatsV2SummaryResponseSchema } from "./statsV2SummaryResponse";

export const UserStatsV2ResponseSchema = z.lazy(() =>
    z.object({
        summary: z.lazy(() => StatsV2SummaryResponseSchema),
        minutes: z.array(z.lazy(() => StatsMinutesEntryResponseSchema)),
        topSongs: z.array(z.lazy(() => StatsRankedItemResponseSchema)),
        topVideos: z.array(z.lazy(() => StatsRankedItemResponseSchema)),
        topAlbums: z.array(z.lazy(() => StatsRankedItemResponseSchema)),
        topArtists: z.array(z.lazy(() => StatsRankedItemResponseSchema)),
        heatmap: z.array(z.lazy(() => StatsHeatmapCellResponseSchema)),
        topSongMedias: z
            .array(z.lazy(() => BaseSongWithAlbumResponseSchema))
            .default([]),
        topVideoMedias: z
            .array(z.lazy(() => BaseVideoResponseSchema))
            .default([]),
        insights: z.lazy(() => StatsInsightsResponseSchema),
    })
);

export type UserStatsV2Response = z.infer<typeof UserStatsV2ResponseSchema>;
