// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncHelloRequestSchema = z.lazy(() =>
    z.object({
        type: z.union([z.literal("hello")]).default("hello"),
        protocol: z.number(),
        schemaVersion: z.number(),
        cursor: z.number().nullable().default(null),
        subscriptions: z.array(z.string()).default([]),
    })
);

export type SyncHelloRequest = z.infer<typeof SyncHelloRequestSchema>;
