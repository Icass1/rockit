// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncErrorMessageSchema = z.lazy(() =>
    z.object({
        type: z.union([z.literal("error")]).default("error"),
        code: z.string(),
        message: z.string(),
    })
);

export type SyncErrorMessage = z.infer<typeof SyncErrorMessageSchema>;
