// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { BaseSongWithAlbumResponseSchema } from "./baseSongWithAlbumResponse";
import { BaseSongWithoutAlbumResponseSchema } from "./baseSongWithoutAlbumResponse";
import { BaseStationResponseSchema } from "./baseStationResponse";
import { BaseVideoResponseSchema } from "./baseVideoResponse";

export const QueueResponseItemSchema = z.lazy(() =>
    z.object({
        queueMediaId: z.number(),
        listPublicId: z.string().nullable(),
        media: z.union([
            z.lazy(() => BaseSongWithAlbumResponseSchema),
            z.lazy(() => BaseVideoResponseSchema),
            z.lazy(() => BaseSongWithoutAlbumResponseSchema),
            z.lazy(() => BaseStationResponseSchema),
        ]),
        bookmarkName: z.string().nullable().default(null),
        startTimeMs: z.number().nullable().default(null),
        endTimeMs: z.number().nullable().default(null),
        randomIndex: z.number(),
        sortedIndex: z.number(),
    })
);

export type QueueResponseItem = z.infer<typeof QueueResponseItemSchema>;
