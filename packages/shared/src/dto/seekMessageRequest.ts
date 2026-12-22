// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SeekMessageRequestSchema = z.lazy(() =>
    z.object({
        playbackId: z.string(),
        queueMediaId: z.number(),
        mediaPublicId: z.string(),
        timeFrom: z.number(),
        timeTo: z.number(),
    })
);

export type SeekMessageRequest = z.infer<typeof SeekMessageRequestSchema>;
