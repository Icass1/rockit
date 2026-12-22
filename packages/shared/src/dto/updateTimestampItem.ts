// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const UpdateTimestampItemSchema = z.lazy(() =>
    z.object({
        line: z.number(),
        timestamp_s: z.number(),
    })
);

export type UpdateTimestampItem = z.infer<typeof UpdateTimestampItemSchema>;
