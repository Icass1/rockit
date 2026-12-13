// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const MediaDetailsResponseSchema = z.object({
    status: z
        .union([
            z.literal("ready"),
            z.literal("unavailable"),
            z.literal("error"),
        ])
        .default("unavailable"),
    details: z.record(z.string(), z.any()).default({}),
});

export type MediaDetailsResponse = z.infer<typeof MediaDetailsResponseSchema>;
