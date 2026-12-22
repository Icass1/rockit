// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const LanguageItemSchema = z.lazy(() =>
    z.object({
        langCode: z.string(),
        language: z.string(),
    })
);

export type LanguageItem = z.infer<typeof LanguageItemSchema>;
