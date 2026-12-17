import type { BaseHttp } from "@/http/baseHttp";
import { getCollectionSongIds } from "@/utils/collectionLikes";
import { z } from "zod";
import type { RemoteQueryDefinition } from "@/models/interfaces/remoteQuery";
import { defineRemoteQuery } from "@/lib/sync/engine/remoteQuery";

/** Params of ``featuredSongIdsQuery``: a featured list id, or null for none. */
export type FeaturedSongIdsParams = string | null;

/**
 * The songs of a featured list (recent mix, most listened…), which the server
 * builds from listens and the engine does not sync. Each app builds it once
 * with its own HTTP client; null params read nothing.
 */
export function featuredSongIdsQuery(
    http: typeof BaseHttp
): RemoteQueryDefinition<FeaturedSongIdsParams, string[]> {
    return defineRemoteQuery<FeaturedSongIdsParams, string[]>({
        name: "featured.songIds",
        schema: z.array(z.string()),
        freshForMs: 5 * 60_000,
        fetch: async (publicId) =>
            publicId ? getCollectionSongIds(http, publicId) : [],
    });
}
