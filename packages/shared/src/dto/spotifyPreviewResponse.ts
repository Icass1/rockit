// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SpotifyPreviewResponseSchema = z.object({
    previewUrl: z.string().nullable(),
});

export type SpotifyPreviewResponse = z.infer<
    typeof SpotifyPreviewResponseSchema
>;
