// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncPlaylistDeleteArgsSchema = z.lazy(() =>
    z.object({
        publicId: z.string(),
    })
);

export type SyncPlaylistDeleteArgs = z.infer<
    typeof SyncPlaylistDeleteArgsSchema
>;
