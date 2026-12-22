// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const DownloadZipRequestSchema = z.lazy(() =>
    z.object({
        ids: z.array(z.string()),
        title: z.string(),
    })
);

export type DownloadZipRequest = z.infer<typeof DownloadZipRequestSchema>;
