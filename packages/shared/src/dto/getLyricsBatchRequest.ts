// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const GetLyricsBatchRequestSchema = z.lazy(() =>
    z.object({
        publicIds: z.array(z.string()),
    })
);

export type GetLyricsBatchRequest = z.infer<typeof GetLyricsBatchRequestSchema>;
