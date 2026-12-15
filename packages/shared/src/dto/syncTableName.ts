// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const SyncTableNameSchema = z.union([
    z.literal("library"),
    z.literal("collections"),
    z.literal("media"),
]);

export type SyncTableName = z.infer<typeof SyncTableNameSchema>;
