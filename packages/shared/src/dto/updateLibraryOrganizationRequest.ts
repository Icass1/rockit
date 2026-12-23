// This file is generated using: python3 -m apps.backend models
// Do not modify this file manually.

import { z } from "zod";
import { LibraryFolderResponseSchema } from "./libraryFolderResponse";

export const UpdateLibraryOrganizationRequestSchema = z.object({
    revision: z.number().default(0),
    view: z
        .union([z.literal("masonry"), z.literal("grid"), z.literal("folders")])
        .default("masonry"),
    sort: z
        .union([
            z.literal("default"),
            z.literal("asc"),
            z.literal("desc"),
            z.literal("recent"),
        ])
        .default("default"),
    filter: z
        .union([
            z.literal("all"),
            z.literal("albums"),
            z.literal("playlists"),
            z.literal("songs"),
            z.literal("videos"),
            z.literal("stations"),
            z.literal("shared"),
            z.literal("offline"),
        ])
        .default("all"),
    folders: z.array(z.lazy(() => LibraryFolderResponseSchema)).default([]),
    locations: z.record(z.string(), z.string()),
});

export type UpdateLibraryOrganizationRequest = z.infer<
    typeof UpdateLibraryOrganizationRequestSchema
>;
