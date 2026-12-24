// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const LibrarySortSchema = z.union([
    z.literal("default"),
    z.literal("asc"),
    z.literal("desc"),
    z.literal("recent"),
]);

export type LibrarySort = z.infer<typeof LibrarySortSchema>;
