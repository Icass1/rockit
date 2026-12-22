// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const StartChunkedUploadRequestSchema = z.lazy(() =>
    z.object({
        fileName: z.string(),
        totalSize: z.number(),
        version: z.string(),
        description: z.string().nullable().default(null),
    })
);

export type StartChunkedUploadRequest = z.infer<
    typeof StartChunkedUploadRequestSchema
>;
