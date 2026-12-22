// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const CollectionSongIdsResponseSchema = z.lazy(() =>
    z.object({
        songIds: z.array(z.string()),
    })
);

export type CollectionSongIdsResponse = z.infer<
    typeof CollectionSongIdsResponseSchema
>;
