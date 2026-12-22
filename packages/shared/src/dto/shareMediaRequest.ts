// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const ShareMediaRequestSchema = z.lazy(() =>
    z.object({
        recipientPublicId: z.string(),
        mediaPublicId: z.string(),
        message: z.string().nullable().default(null),
    })
);

export type ShareMediaRequest = z.infer<typeof ShareMediaRequestSchema>;
