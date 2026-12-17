// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const BookmarkModeNameSchema = z.union([
    z.literal("NOTHING"),
    z.literal("AUTOSKIP"),
    z.literal("REPEAT_FROM_BEGINNING"),
    z.literal("PREVIOUS_BOOKMARK"),
]);

export type BookmarkModeName = z.infer<typeof BookmarkModeNameSchema>;
