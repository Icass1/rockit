// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncMutationResultMessageSchema = z.lazy(() =>
    z.object({
        type: z
            .union([z.literal("mutation_result")])
            .default("mutation_result"),
        mutationId: z.string(),
        ok: z.boolean(),
        cursor: z.number().nullable().default(null),
        error: z.string().nullable().default(null),
    })
);

export type SyncMutationResultMessage = z.infer<
    typeof SyncMutationResultMessageSchema
>;
