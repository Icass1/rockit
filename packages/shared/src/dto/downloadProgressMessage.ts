// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const DownloadProgressMessageSchema = z.lazy(() =>
    z.object({
        type: z
            .union([z.literal("download_progress")])
            .default("download_progress"),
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
        retryCount: z.number().default(0),
    })
);

export type DownloadProgressMessage = z.infer<
    typeof DownloadProgressMessageSchema
>;
