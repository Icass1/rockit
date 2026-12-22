// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const GetBookmarksRequestSchema = z.lazy(() =>
    z.object({
        mediaPublicId: z.string().nullable().default(null),
    })
);

export type GetBookmarksRequest = z.infer<typeof GetBookmarksRequestSchema>;
