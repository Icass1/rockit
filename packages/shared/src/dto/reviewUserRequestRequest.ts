// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const ReviewUserRequestRequestSchema = z.lazy(() =>
    z.object({
        status: z.enum(["PENDING", "ACCEPTED", "REJECTED"]),
        reviewComment: z.string().nullable().default(null),
    })
);

export type ReviewUserRequestRequest = z.infer<
    typeof ReviewUserRequestRequestSchema
>;
