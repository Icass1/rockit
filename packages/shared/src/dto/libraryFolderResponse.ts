// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const LibraryFolderResponseSchema = z.object({
    id: z.string(),
    name: z.string(),
    parentId: z.string().nullable().default(null),
    color: z.string().nullable().default(null),
});

export type LibraryFolderResponse = z.infer<typeof LibraryFolderResponseSchema>;
