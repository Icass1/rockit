// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { BaseSongWithAlbumResponseSchema } from "./baseSongWithAlbumResponse";
import { BaseVideoResponseSchema } from "./baseVideoResponse";
import { StatsHeatmapCellResponseSchema } from "./statsHeatmapCellResponse";
import { StatsMinutesEntryResponseSchema } from "./statsMinutesEntryResponse";
import { StatsRankedItemResponseSchema } from "./statsRankedItemResponse";
import { StatsSummaryResponseSchema } from "./statsSummaryResponse";

export const UserStatsResponseSchema = z.lazy(() =>
    z.object({
        summary: z.lazy(() => StatsSummaryResponseSchema),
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
    })
);

export type UserStatsResponse = z.infer<typeof UserStatsResponseSchema>;
