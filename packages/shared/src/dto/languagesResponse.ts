// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { LanguageItemSchema } from "./languageItem";

export const LanguagesResponseSchema = z.lazy(() =>
    z.object({
        languages: z.array(z.lazy(() => LanguageItemSchema)),
    })
);

export type LanguagesResponse = z.infer<typeof LanguagesResponseSchema>;
