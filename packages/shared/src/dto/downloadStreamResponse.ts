// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const DownloadStreamResponseSchema = z.object({
    status: z.union([
        z.literal("preparing"),
        z.literal("live"),
        z.literal("complete"),
        z.literal("failed"),
    ]),
});

export type DownloadStreamResponse = z.infer<
    typeof DownloadStreamResponseSchema
>;
