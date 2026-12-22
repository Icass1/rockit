// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const VibeResultSchema = z.lazy(() =>
    z.object({
        score: z.number(),
        descriptor: z.string(),
        sharedArtistsCount: z.number(),
    })
);

export type VibeResult = z.infer<typeof VibeResultSchema>;
