// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const LibraryFolderSelectionRequestSchema = z.object({
    mediaPublicIds: z.array(z.string()),
    folderPublicId: z.string().nullable(),
});

export type LibraryFolderSelectionRequest = z.infer<
    typeof LibraryFolderSelectionRequestSchema
>;
