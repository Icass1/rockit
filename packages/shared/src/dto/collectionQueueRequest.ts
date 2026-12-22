// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const CollectionQueueRequestSchema = z.lazy(() =>
    z.object({
        startPublicId: z.string().nullable().default(null),
    })
);

export type CollectionQueueRequest = z.infer<
    typeof CollectionQueueRequestSchema
>;
