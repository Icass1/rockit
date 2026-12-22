// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const DownloadItemResponseSchema = z.lazy(() =>
    z.object({
        publicId: z.string(),
        mediaPublicId: z.string(),
        name: z.string(),
        subtitle: z.string().nullable().default(null),
        status: z.enum([
            "PENDING",
            "IN_PROGRESS",
            "COMPLETED",
            "FAILED",
            "FETCHING",
            "WAITING_FOR_QUEUE_SETUP",
            "RETRYING",
            "CANCELLED",
        ]),
        progress: z.number(),
        imageUrl: z.string().nullable().default(null),
        dateStarted: z.iso.datetime(),
        dateEnded: z.iso.datetime().nullable(),
        contentType: z.string(),
        retryCount: z.number().default(0),
    })
);

export type DownloadItemResponse = z.infer<typeof DownloadItemResponseSchema>;
