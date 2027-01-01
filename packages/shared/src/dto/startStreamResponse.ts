// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const StartStreamResponseSchema = z.object({
    downloadPublicId: z.string(),
});

export type StartStreamResponse = z.infer<typeof StartStreamResponseSchema>;
