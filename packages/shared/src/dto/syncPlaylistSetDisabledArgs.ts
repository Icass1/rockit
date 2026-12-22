// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncPlaylistSetDisabledArgsSchema = z.lazy(() =>
    z.object({
        playlistPublicId: z.string(),
        mediaPublicId: z.string(),
        disabled: z.boolean(),
    })
);

export type SyncPlaylistSetDisabledArgs = z.infer<
    typeof SyncPlaylistSetDisabledArgsSchema
>;
