// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const MediaTypeNameSchema = z.union([
    z.literal("artist"),
    z.literal("album"),
    z.literal("playlist"),
    z.literal("song"),
    z.literal("video"),
    z.literal("radio"),
]);

export type MediaTypeName = z.infer<typeof MediaTypeNameSchema>;
