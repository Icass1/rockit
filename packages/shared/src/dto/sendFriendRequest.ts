// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SendFriendRequestSchema = z.lazy(() =>
    z.object({
        userPublicId: z.string(),
        message: z.string().nullable().default(null),
    })
);

export type SendFriendRequest = z.infer<typeof SendFriendRequestSchema>;
