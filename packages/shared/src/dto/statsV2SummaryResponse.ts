// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const StatsV2SummaryResponseSchema = z.lazy(() =>
    z.object({
        uniqueMediasListened: z.number(),
        uniqueSongsListened: z.number(),
        uniqueVideosListened: z.number(),
        totalListenSessions: z.number(),
        totalPlayTimeMs: z.number(),
        totalPlayTimeMinutes: z.number(),
        avgPlayTimePerMediaMs: z.number(),
        currentStreak: z.number(),
        streakShields: z.number().default(0),
        streakShieldProgress: z.number().default(0),
        streakShieldLimit: z.number().default(7),
        streakShieldGoal: z.number().default(7),
    })
);

export type StatsV2SummaryResponse = z.infer<
    typeof StatsV2SummaryResponseSchema
>;
