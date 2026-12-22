// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const FriendStatsResponseSchema = z.lazy(() =>
    z.object({
        username: z.string(),
        imageUrl: z.string().nullable().default(null),
        minutesListened: z.number().default(0),
        songsListened: z.number().default(0),
        currentStreak: z.number().default(0),
        level: z.number().default(1),
        xp: z.number().default(0),
    })
);

export type FriendStatsResponse = z.infer<typeof FriendStatsResponseSchema>;
