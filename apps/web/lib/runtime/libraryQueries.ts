import { StatsRankedItemResponseSchema, type UserStatsResponse } from "@/dto";
import { Http } from "@/lib/http";
import { defineRemoteQuery } from "@/lib/sync/engine/remoteQuery";

/**
 * The albums the user played most in the last 30 days, shown at the top of
 * the library. Stats cannot be synced, so they are a remote query: the cached
 * list renders at once and is refreshed in the background.
 */
export const libraryTopAlbumsQuery = defineRemoteQuery<
    null,
    UserStatsResponse["topAlbums"]
>({
    name: "library.topAlbums",
    schema: StatsRankedItemResponseSchema.array(),
    freshForMs: 5 * 60_000,
    fetch: async () => {
        const response = await Http.getUserStats({
            range: "30d",
            start: null,
            end: null,
            timezoneOffsetMinutes: 0,
        });
        if (!response.isOk()) throw new Error(response.message);
        return response.result.topAlbums;
    },
});
