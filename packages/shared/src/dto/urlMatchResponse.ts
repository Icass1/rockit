// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const UrlMatchResponseSchema = z.lazy(() =>
    z.object({
        path: z.string().nullable().default(null),
    })
);

export type UrlMatchResponse = z.infer<typeof UrlMatchResponseSchema>;
