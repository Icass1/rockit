// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { SharedMediasResponseSchema } from "./sharedMediasResponse";

export const SharedFolderResponseSchema = z.object({
    name: z.string(),
    color: z.string().nullable(),
    contents: z.lazy(() => SharedMediasResponseSchema),
});

export type SharedFolderResponse = z.infer<typeof SharedFolderResponseSchema>;
