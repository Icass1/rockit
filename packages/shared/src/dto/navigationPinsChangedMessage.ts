// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { NavigationPinResponseSchema } from "./navigationPinResponse";

export const NavigationPinsChangedMessageSchema = z.lazy(() =>
    z.object({
        type: z
            .union([z.literal("navigation_pins_changed")])
            .default("navigation_pins_changed"),
        pins: z.array(z.lazy(() => NavigationPinResponseSchema)),
    })
);

export type NavigationPinsChangedMessage = z.infer<
    typeof NavigationPinsChangedMessageSchema
>;
