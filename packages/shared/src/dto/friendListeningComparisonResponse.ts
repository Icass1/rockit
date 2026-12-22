// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { FriendListeningPointSchema } from "./friendListeningPoint";
import { FriendListeningSummarySchema } from "./friendListeningSummary";

export const FriendListeningComparisonResponseSchema = z.lazy(() =>
    z.object({
        points: z.array(z.lazy(() => FriendListeningPointSchema)),
        mine: z.lazy(() => FriendListeningSummarySchema),
        friend: z.lazy(() => FriendListeningSummarySchema),
    })
);

export type FriendListeningComparisonResponse = z.infer<
    typeof FriendListeningComparisonResponseSchema
>;
