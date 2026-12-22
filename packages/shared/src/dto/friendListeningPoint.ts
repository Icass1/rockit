// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const FriendListeningPointSchema = z.lazy(() =>
    z.object({
        start: z.iso.datetime(),
        end: z.iso.datetime(),
        myMinutes: z.number(),
        friendMinutes: z.number(),
    })
);

export type FriendListeningPoint = z.infer<typeof FriendListeningPointSchema>;
