// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const StreakResponseSchema = z.lazy(() =>
    z.object({
        currentStreak: z.number(),
    })
);

export type StreakResponse = z.infer<typeof StreakResponseSchema>;
