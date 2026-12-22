// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncPlaylistAddContributorArgsSchema = z.lazy(() =>
    z.object({
        playlistPublicId: z.string(),
        userPublicId: z.string(),
        role: z.union([z.literal("EDITOR"), z.literal("VIEWER")]),
    })
);

export type SyncPlaylistAddContributorArgs = z.infer<
    typeof SyncPlaylistAddContributorArgsSchema
>;
