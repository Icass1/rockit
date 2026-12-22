// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const AddVersionRequestSchema = z.lazy(() =>
    z.object({
        version: z.string(),
        apkFilename: z.string(),
        description: z.string().nullable().default(null),
    })
);

export type AddVersionRequest = z.infer<typeof AddVersionRequestSchema>;
