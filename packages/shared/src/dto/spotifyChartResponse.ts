// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { BaseSearchResultsItemSchema } from "./baseSearchResultsItem";
import { BaseSongWithAlbumResponseSchema } from "./baseSongWithAlbumResponse";

export const SpotifyChartResponseSchema = z.lazy(() =>
    z.object({
        tracks: z.array(z.lazy(() => BaseSearchResultsItemSchema)),
        songs: z.array(z.lazy(() => BaseSongWithAlbumResponseSchema)),
    })
);

export type SpotifyChartResponse = z.infer<typeof SpotifyChartResponseSchema>;
