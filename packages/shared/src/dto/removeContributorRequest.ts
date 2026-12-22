// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const RemoveContributorRequestSchema = z.lazy(() =>
    z.object({
        targetUserPublicId: z.string(),
    })
);

export type RemoveContributorRequest = z.infer<
    typeof RemoveContributorRequestSchema
>;
