// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncLikeMediaArgsSchema = z.lazy(() =>
    z.object({
        mediaPublicIds: z.array(z.string()),
    })
);

export type SyncLikeMediaArgs = z.infer<typeof SyncLikeMediaArgsSchema>;
