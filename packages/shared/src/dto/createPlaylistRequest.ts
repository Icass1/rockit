// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const CreatePlaylistRequestSchema = z.lazy(() =>
    z.object({
        name: z.string(),
        description: z.string().nullable().default(null),
        isPublic: z.boolean().default(true),
    })
);

export type CreatePlaylistRequest = z.infer<typeof CreatePlaylistRequestSchema>;
