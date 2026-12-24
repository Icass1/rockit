// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const LibrarySearchSortSchema = z.union([
    z.literal("relevance"),
    z.literal("name_asc"),
    z.literal("name_desc"),
    z.literal("recent"),
]);

export type LibrarySearchSort = z.infer<typeof LibrarySearchSortSchema>;
