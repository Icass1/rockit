// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const ListenTogetherInviteRequestSchema = z.lazy(() =>
    z.object({
        userPublicId: z.string(),
    })
);

export type ListenTogetherInviteRequest = z.infer<
    typeof ListenTogetherInviteRequestSchema
>;
