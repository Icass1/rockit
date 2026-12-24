// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const LibraryViewSchema = z.union([
    z.literal("masonry"),
    z.literal("grid"),
    z.literal("folders"),
]);

export type LibraryView = z.infer<typeof LibraryViewSchema>;
