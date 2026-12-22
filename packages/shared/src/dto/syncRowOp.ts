// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncRowOpSchema = z.lazy(() =>
    z.object({
        table: z.string(),
        key: z.string(),
        value: z.record(z.string(), z.any()).nullable(),
    })
);

export type SyncRowOp = z.infer<typeof SyncRowOpSchema>;
