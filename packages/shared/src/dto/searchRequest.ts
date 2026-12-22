// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SearchRequestSchema = z.lazy(() =>
    z.object({
        query: z.string(),
        includeSources: z.boolean().default(false),
    })
);

export type SearchRequest = z.infer<typeof SearchRequestSchema>;
