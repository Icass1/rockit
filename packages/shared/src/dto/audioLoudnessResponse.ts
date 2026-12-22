// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const AudioLoudnessResponseSchema = z.lazy(() =>
    z.object({
        integratedLufs: z.number(),
        truePeakDbtp: z.number(),
    })
);

export type AudioLoudnessResponse = z.infer<typeof AudioLoudnessResponseSchema>;
