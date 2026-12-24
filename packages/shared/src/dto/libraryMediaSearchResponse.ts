// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { BaseAlbumWithoutSongsResponseSchema } from "./baseAlbumWithoutSongsResponse";
import { BasePlaylistWithoutMediasResponseSchema } from "./basePlaylistWithoutMediasResponse";
import { BaseSongWithAlbumResponseSchema } from "./baseSongWithAlbumResponse";
import { BaseStationResponseSchema } from "./baseStationResponse";
import { BaseVideoResponseSchema } from "./baseVideoResponse";

export const LibraryMediaSearchResponseSchema = z.object({
    medias: z.array(
        z.union([
            z.lazy(() => BaseAlbumWithoutSongsResponseSchema),
            z.lazy(() => BasePlaylistWithoutMediasResponseSchema),
            z.lazy(() => BaseSongWithAlbumResponseSchema),
            z.lazy(() => BaseVideoResponseSchema),
            z.lazy(() => BaseStationResponseSchema),
        ])
    ),
    total: z.number(),
    offset: z.number(),
    limit: z.number(),
    hasMore: z.boolean(),
});

export type LibraryMediaSearchResponse = z.infer<
    typeof LibraryMediaSearchResponseSchema
>;
