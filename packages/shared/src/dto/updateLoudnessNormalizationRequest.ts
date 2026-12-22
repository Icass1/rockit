// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const UpdateLoudnessNormalizationRequestSchema = z.lazy(() =>
    z.object({
        enabled: z.boolean(),
    })
);

export type UpdateLoudnessNormalizationRequest = z.infer<
    typeof UpdateLoudnessNormalizationRequestSchema
>;
