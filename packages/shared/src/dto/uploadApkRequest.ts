// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const UploadApkRequestSchema = z.lazy(() =>
    z.object({
        version: z.string(),
        description: z.string().nullable().default(null),
        fileContent: z.string(),
        fileName: z.string(),
    })
);

export type UploadApkRequest = z.infer<typeof UploadApkRequestSchema>;
