// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const FriendActivityItemSchema = z.lazy(() =>
    z.object({
        userPublicId: z.string(),
        username: z.string(),
        userImageUrl: z.string().nullable().default(null),
        mediaPublicId: z.string(),
        mediaName: z.string(),
        mediaImageUrl: z.string().nullable().default(null),
        listenedAt: z.string(),
    })
);

export type FriendActivityItem = z.infer<typeof FriendActivityItemSchema>;
