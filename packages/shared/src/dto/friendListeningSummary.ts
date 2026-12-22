// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { StatsRankedItemResponseSchema } from "./statsRankedItemResponse";

export const FriendListeningSummarySchema = z.lazy(() =>
    z.object({
        minutes: z.number(),
        currentStreak: z.number(),
        longestStreak: z.number(),
        bestMonth: z.iso.datetime().nullable(),
        bestMonthMinutes: z.number(),
        topSongs: z.array(z.lazy(() => StatsRankedItemResponseSchema)),
    })
);

export type FriendListeningSummary = z.infer<
    typeof FriendListeningSummarySchema
>;
