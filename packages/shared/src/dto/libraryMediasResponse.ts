// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { BaseAlbumWithoutSongsResponseSchema } from "./baseAlbumWithoutSongsResponse";
import { BasePlaylistWithoutMediasResponseSchema } from "./basePlaylistWithoutMediasResponse";
import { BaseSongWithAlbumResponseSchema } from "./baseSongWithAlbumResponse";
import { BaseStationResponseSchema } from "./baseStationResponse";
import { BaseVideoResponseSchema } from "./baseVideoResponse";
import { LibraryResponseItemSchema } from "./libraryResponseItem";

export const LibraryMediasResponseSchema = z.lazy(() =>
    z.object({
        albums: z.array(
            LibraryResponseItemSchema.unwrap().extend({
                item: z.union([
                    z.lazy(() => BaseAlbumWithoutSongsResponseSchema),
                ]),
            })
        ),
        playlists: z.array(
            LibraryResponseItemSchema.unwrap().extend({
                item: z.union([
                    z.lazy(() => BasePlaylistWithoutMediasResponseSchema),
                ]),
            })
        ),
        songs: z.array(
            LibraryResponseItemSchema.unwrap().extend({
                item: z.union([z.lazy(() => BaseSongWithAlbumResponseSchema)]),
            })
        ),
        videos: z.array(
            LibraryResponseItemSchema.unwrap().extend({
                item: z.union([z.lazy(() => BaseVideoResponseSchema)]),
            })
        ),
        stations: z.array(
            LibraryResponseItemSchema.unwrap().extend({
                item: z.union([z.lazy(() => BaseStationResponseSchema)]),
            })
        ),
        shared: z.array(
            LibraryResponseItemSchema.unwrap().extend({
                item: z.union([
                    z.lazy(() => BasePlaylistWithoutMediasResponseSchema),
                ]),
            })
        ),
    })
);

export type LibraryMediasResponse = z.infer<typeof LibraryMediasResponseSchema>;
