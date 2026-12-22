// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncLibraryRowSchema = z.lazy(() =>
    z.object({
        publicId: z.string(),
        type: z.union([
            z.literal("artist"),
            z.literal("album"),
            z.literal("playlist"),
            z.literal("song"),
            z.literal("video"),
            z.literal("radio"),
        ]),
        addedAt: z.iso.datetime(),
    })
);

export type SyncLibraryRow = z.infer<typeof SyncLibraryRowSchema>;
