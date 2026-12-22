// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { BuildResponseSchema } from "./buildResponse";

export const AllBuildsResponseSchema = z.lazy(() =>
    z.object({
        builds: z.array(z.lazy(() => BuildResponseSchema)),
    })
);

export type AllBuildsResponse = z.infer<typeof AllBuildsResponseSchema>;
