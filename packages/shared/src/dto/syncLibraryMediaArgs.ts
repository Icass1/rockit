// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncLibraryMediaArgsSchema = z.lazy(() =>
    z.object({
        mediaPublicId: z.string(),
    })
);

export type SyncLibraryMediaArgs = z.infer<typeof SyncLibraryMediaArgsSchema>;
