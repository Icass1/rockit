// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncSubscribeRequestSchema = z.lazy(() =>
    z.object({
        type: z.union([z.literal("subscribe")]).default("subscribe"),
        publicIds: z.array(z.string()),
    })
);

export type SyncSubscribeRequest = z.infer<typeof SyncSubscribeRequestSchema>;
