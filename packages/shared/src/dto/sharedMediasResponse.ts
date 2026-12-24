// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { BaseAlbumWithoutSongsResponseSchema } from "./baseAlbumWithoutSongsResponse";
import { BaseArtistResponseSchema } from "./baseArtistResponse";
import { BasePlaylistWithoutMediasResponseSchema } from "./basePlaylistWithoutMediasResponse";
import { BaseSongWithAlbumResponseSchema } from "./baseSongWithAlbumResponse";
import { BaseStationResponseSchema } from "./baseStationResponse";
import { BaseVideoResponseSchema } from "./baseVideoResponse";

export const SharedMediasResponseSchema = z.object({
    medias: z.array(
        z.union([
            z.lazy(() => BaseAlbumWithoutSongsResponseSchema),
            z.lazy(() => BaseArtistResponseSchema),
            z.lazy(() => BasePlaylistWithoutMediasResponseSchema),
            z.lazy(() => BaseSongWithAlbumResponseSchema),
            z.lazy(() => BaseVideoResponseSchema),
            z.lazy(() => BaseStationResponseSchema),
        ])
    ),
});

export type SharedMediasResponse = z.infer<typeof SharedMediasResponseSchema>;
