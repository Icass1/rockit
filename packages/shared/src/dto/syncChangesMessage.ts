// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { SyncRowOpSchema } from "./syncRowOp";

export const SyncChangesMessageSchema = z.lazy(() =>
    z.object({
        type: z.union([z.literal("changes")]).default("changes"),
        cursor: z.number(),
        ops: z.array(z.lazy(() => SyncRowOpSchema)),
    })
);

export type SyncChangesMessage = z.infer<typeof SyncChangesMessageSchema>;
