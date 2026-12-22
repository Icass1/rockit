// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { SyncRowOpSchema } from "./syncRowOp";

export const SyncBootstrapRowsMessageSchema = z.lazy(() =>
    z.object({
        type: z.union([z.literal("bootstrap_rows")]).default("bootstrap_rows"),
        ops: z.array(z.lazy(() => SyncRowOpSchema)),
        sent: z.number(),
    })
);

export type SyncBootstrapRowsMessage = z.infer<
    typeof SyncBootstrapRowsMessageSchema
>;
