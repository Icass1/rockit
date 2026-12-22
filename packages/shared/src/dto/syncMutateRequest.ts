// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncMutateRequestSchema = z.lazy(() =>
    z.object({
        type: z.union([z.literal("mutate")]).default("mutate"),
        mutationId: z.string(),
        name: z.string(),
        args: z.record(z.string(), z.any()),
    })
);

export type SyncMutateRequest = z.infer<typeof SyncMutateRequestSchema>;
