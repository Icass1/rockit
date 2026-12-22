// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncFetchRequestSchema = z.lazy(() =>
    z.object({
        type: z.union([z.literal("fetch")]).default("fetch"),
        publicIds: z.array(z.string()),
    })
);

export type SyncFetchRequest = z.infer<typeof SyncFetchRequestSchema>;
