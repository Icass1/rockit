// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { BaseStationResponseSchema } from "./baseStationResponse";
import { SyncSongMediaSchema } from "./syncSongMedia";
import { SyncVideoMediaSchema } from "./syncVideoMedia";

export const SyncMediaRowSchema = z.lazy(() =>
    z.object({
        publicId: z.string(),
        media: z.union([
            z.lazy(() => SyncSongMediaSchema),
            z.lazy(() => SyncVideoMediaSchema),
            z.lazy(() => BaseStationResponseSchema),
        ]),
    })
);

export type SyncMediaRow = z.infer<typeof SyncMediaRowSchema>;
