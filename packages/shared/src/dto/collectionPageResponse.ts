// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { BaseAlbumWithSongsResponseSchema } from "./baseAlbumWithSongsResponse";
import { BasePlaylistForPlaylistResponseSchema } from "./basePlaylistForPlaylistResponse";
import { BasePlaylistWithMediasResponseSchema } from "./basePlaylistWithMediasResponse";
import { BaseSongWithAlbumResponseSchema } from "./baseSongWithAlbumResponse";
import { BaseStationResponseSchema } from "./baseStationResponse";
import { BaseVideoResponseSchema } from "./baseVideoResponse";
import { PlaylistResponseItemSchema } from "./playlistResponseItem";

export const CollectionPageResponseSchema = z.lazy(() =>
    z.object({
        collection: z.union([
            z.lazy(() => BasePlaylistWithMediasResponseSchema),
            z.lazy(() => BaseAlbumWithSongsResponseSchema),
        ]),
        items: z.array(
            z.union([
                PlaylistResponseItemSchema.unwrap().extend({
                    item: z.union([
                        z.lazy(() => BaseSongWithAlbumResponseSchema),
                    ]),
                }),
                PlaylistResponseItemSchema.unwrap().extend({
                    item: z.union([z.lazy(() => BaseVideoResponseSchema)]),
                }),
                PlaylistResponseItemSchema.unwrap().extend({
                    item: z.union([z.lazy(() => BaseStationResponseSchema)]),
                }),
                PlaylistResponseItemSchema.unwrap().extend({
                    item: z.union([
                        z.lazy(() => BasePlaylistForPlaylistResponseSchema),
                    ]),
                }),
                PlaylistResponseItemSchema.unwrap().extend({
                    item: z.union([
                        z.lazy(() => BaseAlbumWithSongsResponseSchema),
                    ]),
                }),
            ])
        ),
        offset: z.number(),
        limit: z.number(),
        total: z.number(),
        hasMore: z.boolean(),
    })
);

export type CollectionPageResponse = z.infer<
    typeof CollectionPageResponseSchema
>;
