// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const RegisterResponseSchema = z.lazy(() =>
    z.object({
        userId: z.string(),
        sessionId: z.string().nullable().default(null),
    })
);

export type RegisterResponse = z.infer<typeof RegisterResponseSchema>;
