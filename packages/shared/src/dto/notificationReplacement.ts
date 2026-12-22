// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";

export const NotificationReplacementSchema = z.lazy(() =>
    z.object({
        key: z.string(),
        value: z.string(),
    })
);

export type NotificationReplacement = z.infer<
    typeof NotificationReplacementSchema
>;
