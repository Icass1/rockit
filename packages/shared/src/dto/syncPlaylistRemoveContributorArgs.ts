// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncPlaylistRemoveContributorArgsSchema = z.lazy(() =>
    z.object({
        playlistPublicId: z.string(),
        userPublicId: z.string(),
    })
);

export type SyncPlaylistRemoveContributorArgs = z.infer<
    typeof SyncPlaylistRemoveContributorArgsSchema
>;
