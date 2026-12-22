// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { CurrentQueueMessageRequestItemSchema } from "./currentQueueMessageRequestItem";

export const CurrentQueueMessageRequestSchema = z.lazy(() =>
    z.object({
        queue: z.array(z.lazy(() => CurrentQueueMessageRequestItemSchema)),
    })
);

export type CurrentQueueMessageRequest = z.infer<
    typeof CurrentQueueMessageRequestSchema
>;
