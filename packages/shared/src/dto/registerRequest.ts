// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const RegisterRequestSchema = z.lazy(() =>
    z.object({
        username: z.string(),
        password: z.string(),
        repeatPassword: z.string(),
        platform: z.enum(["WEB", "MOBILE"]),
        rememberMe: z.boolean(),
    })
);

export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;
