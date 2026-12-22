// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncLikeRowSchema = z.lazy(() =>
    z.object({
        publicId: z.string(),
        addedAt: z.iso.datetime(),
    })
);

export type SyncLikeRow = z.infer<typeof SyncLikeRowSchema>;
