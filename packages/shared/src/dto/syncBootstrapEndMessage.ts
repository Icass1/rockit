// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncBootstrapEndMessageSchema = z.lazy(() =>
    z.object({
        type: z.union([z.literal("bootstrap_end")]).default("bootstrap_end"),
        cursor: z.number(),
    })
);

export type SyncBootstrapEndMessage = z.infer<
    typeof SyncBootstrapEndMessageSchema
>;
