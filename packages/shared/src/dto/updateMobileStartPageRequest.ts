// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const UpdateMobileStartPageRequestSchema = z.lazy(() =>
    z.object({
        startInLibrary: z.boolean(),
    })
);

export type UpdateMobileStartPageRequest = z.infer<
    typeof UpdateMobileStartPageRequestSchema
>;
