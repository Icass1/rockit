// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncBookmarkRemoveArgsSchema = z.lazy(() =>
    z.object({
        publicId: z.string(),
    })
);

export type SyncBookmarkRemoveArgs = z.infer<
    typeof SyncBookmarkRemoveArgsSchema
>;
