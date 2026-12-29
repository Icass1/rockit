// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const LibraryFolderLinkResponseSchema = z.object({
    token: z.string().nullable(),
});

export type LibraryFolderLinkResponse = z.infer<
    typeof LibraryFolderLinkResponseSchema
>;
