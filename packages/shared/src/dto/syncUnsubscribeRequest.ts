// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncUnsubscribeRequestSchema = z.lazy(() =>
    z.object({
        type: z.union([z.literal("unsubscribe")]).default("unsubscribe"),
        publicIds: z.array(z.string()),
    })
);

export type SyncUnsubscribeRequest = z.infer<
    typeof SyncUnsubscribeRequestSchema
>;
