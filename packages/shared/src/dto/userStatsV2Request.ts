// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const UserStatsV2RequestSchema = z.lazy(() =>
    z.object({
        range: z
            .union([
                z.literal("today"),
                z.literal("7d"),
                z.literal("30d"),
                z.literal("1y"),
                z.literal("all"),
                z.literal("custom"),
            ])
            .default("7d"),
        start: z.iso.datetime().nullable().default(null),
        end: z.iso.datetime().nullable().default(null),
        timezoneOffsetMinutes: z.number().default(0),
    })
);

export type UserStatsV2Request = z.infer<typeof UserStatsV2RequestSchema>;
