// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncPlaylistCreateArgsSchema = z.lazy(() =>
    z.object({
        publicId: z.string(),
        name: z.string(),
    })
);

export type SyncPlaylistCreateArgs = z.infer<
    typeof SyncPlaylistCreateArgsSchema
>;
