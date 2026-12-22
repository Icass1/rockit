// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const UpdateLangRequestSchema = z.lazy(() =>
    z.object({
        lang: z.string(),
    })
);

export type UpdateLangRequest = z.infer<typeof UpdateLangRequestSchema>;
