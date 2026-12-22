// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncWelcomeMessageSchema = z.lazy(() =>
    z.object({
        type: z.union([z.literal("welcome")]).default("welcome"),
        protocol: z.number(),
        schemaVersion: z.number(),
        mode: z.union([z.literal("bootstrap"), z.literal("catchup")]),
    })
);

export type SyncWelcomeMessage = z.infer<typeof SyncWelcomeMessageSchema>;
