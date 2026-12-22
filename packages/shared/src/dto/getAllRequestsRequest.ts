// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const GetAllRequestsRequestSchema = z.lazy(() =>
    z.object({
        status: z
            .enum(["PENDING", "ACCEPTED", "REJECTED"])
            .nullable()
            .default(null),
        limit: z.number().default(50),
        offset: z.number().default(0),
    })
);

export type GetAllRequestsRequest = z.infer<typeof GetAllRequestsRequestSchema>;
