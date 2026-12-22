// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const StartDownloadRequestSchema = z.lazy(() =>
    z.object({
        ids: z.array(z.string()),
        title: z.string(),
        replaceExisting: z.boolean().default(false),
    })
);

export type StartDownloadRequest = z.infer<typeof StartDownloadRequestSchema>;
