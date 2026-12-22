// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const LoginResponseSchema = z.lazy(() =>
    z.object({
        userId: z.string(),
        sessionId: z.string().nullable().default(null),
    })
);

export type LoginResponse = z.infer<typeof LoginResponseSchema>;
