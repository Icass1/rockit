// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncBootstrapBeginMessageSchema = z.lazy(() =>
    z.object({
        type: z
            .union([z.literal("bootstrap_begin")])
            .default("bootstrap_begin"),
        totals: z.record(z.string(), z.number()),
    })
);

export type SyncBootstrapBeginMessage = z.infer<
    typeof SyncBootstrapBeginMessageSchema
>;
