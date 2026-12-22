// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const VocabularyResponseSchema = z.lazy(() =>
    z.object({
        vocabulary: z.record(z.string(), z.string()),
        currentLang: z.string(),
    })
);

export type VocabularyResponse = z.infer<typeof VocabularyResponseSchema>;
