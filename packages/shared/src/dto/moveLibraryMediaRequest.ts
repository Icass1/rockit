// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const MoveLibraryMediaRequestSchema = z.object({
    folderPublicId: z.string().nullable(),
});

export type MoveLibraryMediaRequest = z.infer<
    typeof MoveLibraryMediaRequestSchema
>;
